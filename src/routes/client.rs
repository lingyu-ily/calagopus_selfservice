use crate::{PACKAGE_NAME, settings_data::*};
use axum::{extract::Path, http::StatusCode};
use serde::{Deserialize, Serialize};
use shared::{
    ApiError, GetState, State,
    models::{
        ByUuid, CreatableModel, DeletableModel,
        egg_configuration::{
            EggConfigAllocationsDeployment, EggConfiguration, EggConfigurationTarget,
        },
        location::Location,
        nest_egg::NestEgg,
        nest_egg_variable::NestEggVariable,
        node::Node,
        node_allocation::NodeAllocation,
        server::{AdminApiServerLimits, ApiServerFeatureLimits, CreateServerOptions, Server},
        server_backup::ServerBackup,
        user::{GetPermissionManager, GetUser, User},
        user_activity::GetUserActivityLogger,
    },
    response::{ApiResponse, ApiResponseResult},
};
use sqlx::Row;
use std::collections::{HashMap, HashSet};
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};

// Calagopus 1.2.11 added an optional server UUID for reclaiming Allocations.
// Select the call signature at compile time. New servers have no Allocations to reclaim.
trait AllocateForNewServer<Args, ReclaimArg> {
    type Output;

    fn for_new_server(self, args: Args) -> Self::Output;
}

impl<F, A, B, C, D, Output> AllocateForNewServer<(A, B, C, D), ()> for F
where
    F: FnOnce(A, B, C, D) -> Output,
{
    type Output = Output;

    fn for_new_server(self, (state, deployment, node, variables): (A, B, C, D)) -> Output {
        self(state, deployment, node, variables)
    }
}

impl<F, A, B, C, D, Output> AllocateForNewServer<(A, B, C, D), Option<uuid::Uuid>> for F
where
    F: FnOnce(A, B, C, D, Option<uuid::Uuid>) -> Output,
{
    type Output = Output;

    fn for_new_server(self, (state, deployment, node, variables): (A, B, C, D)) -> Output {
        self(state, deployment, node, variables, None)
    }
}

// Resolve deployment rules for the actual node, preserving the panel's candidate order.
fn allocation_candidates<T>(
    configurations: &[EggConfiguration],
    targets: impl IntoIterator<Item = (T, EggConfigurationTarget)>,
) -> Result<Vec<(T, EggConfigAllocationsDeployment)>, &'static str> {
    let candidates: Vec<_> = targets
        .into_iter()
        .filter_map(|(candidate, target)| {
            EggConfiguration::merge(configurations, &target)
                .config_allocations
                .map(|allocations| (candidate, allocations.deployment))
        })
        .collect();
    if candidates.is_empty() {
        Err("the selected Egg has no deployment Allocation configuration on eligible nodes")
    } else {
        Ok(candidates)
    }
}

#[derive(ToSchema, Serialize, Clone, Copy, Debug, Default)]
pub struct ResourceUsage {
    pub servers: i64,
    pub cpu: i64,
    pub memory_mib: i64,
    pub has_unlimited_cpu: bool,
    pub has_unlimited_memory: bool,
}

#[derive(ToSchema, Serialize, Clone, Copy, Debug, Default)]
pub struct RemainingResources {
    pub servers: i64,
    pub cpu: i64,
    pub memory_mib: i64,
}

#[derive(ToSchema, Serialize)]
pub struct CatalogVariable {
    pub env_variable: String,
    pub name: String,
    pub description: Option<String>,
    pub default_value: Option<String>,
    pub secret: bool,
    pub rules: Vec<String>,
}

#[derive(ToSchema, Serialize)]
pub struct CatalogEgg {
    pub uuid: uuid::Uuid,
    pub name: String,
    pub resource_defaults: EggResourceDefaults,
    pub variables: Vec<CatalogVariable>,
}

#[derive(ToSchema, Serialize)]
pub struct CatalogLocation {
    pub uuid: uuid::Uuid,
    pub name: String,
    pub description: Option<String>,
}

#[derive(ToSchema, Serialize)]
pub struct CatalogResponse {
    pub enabled: bool,
    pub quota: Quota,
    pub usage: ResourceUsage,
    pub remaining: RemainingResources,
    pub per_server: PerServerLimits,
    pub fixed: FixedLimits,
    pub eggs: Vec<CatalogEgg>,
    pub locations: Vec<CatalogLocation>,
}

fn get_settings(
    app_settings: &shared::settings::AppSettings,
) -> Result<ExtensionSettingsData, anyhow::Error> {
    Ok(app_settings
        .get_extension_settings::<ExtensionSettingsData>(PACKAGE_NAME)?
        .clone())
}

fn calculate_remaining(quota: &Quota, usage: ResourceUsage) -> RemainingResources {
    RemainingResources {
        servers: quota.max_servers.saturating_sub(usage.servers).max(0),
        cpu: if usage.has_unlimited_cpu {
            0
        } else {
            quota.total_cpu.saturating_sub(usage.cpu).max(0)
        },
        memory_mib: if usage.has_unlimited_memory {
            0
        } else {
            quota
                .total_memory_mib
                .saturating_sub(usage.memory_mib)
                .max(0)
        },
    }
}

async fn resource_usage(
    executor: impl sqlx::Executor<'_, Database = sqlx::Postgres>,
    user_uuid: uuid::Uuid,
) -> Result<ResourceUsage, sqlx::Error> {
    let row = sqlx::query(
        r#"
        SELECT
            COUNT(*)::BIGINT AS servers,
            COALESCE(SUM(cpu), 0)::BIGINT AS cpu,
            COALESCE(SUM(memory), 0)::BIGINT AS memory_mib,
            COALESCE(BOOL_OR(cpu = 0), false) AS has_unlimited_cpu,
            COALESCE(BOOL_OR(memory = 0), false) AS has_unlimited_memory
        FROM servers
        WHERE owner_uuid = $1
        "#,
    )
    .bind(user_uuid)
    .fetch_one(executor)
    .await?;

    Ok(ResourceUsage {
        servers: row.try_get("servers")?,
        cpu: row.try_get("cpu")?,
        memory_mib: row.try_get("memory_mib")?,
        has_unlimited_cpu: row.try_get("has_unlimited_cpu")?,
        has_unlimited_memory: row.try_get("has_unlimited_memory")?,
    })
}

async fn build_catalog(
    state: &State,
    user: &User,
    settings: ExtensionSettingsData,
) -> Result<CatalogResponse, anyhow::Error> {
    let quota = settings.effective_quota(user);
    let usage = resource_usage(state.database.read(), user.uuid).await?;
    let remaining = calculate_remaining(&quota, usage);
    let enabled = settings.enabled && quota.enabled && !user.suspended;

    let mut eggs = Vec::new();
    let mut locations = Vec::new();
    if enabled {
        for uuid in &settings.allowed_egg_uuids {
            let Some(egg) = NestEgg::by_uuid_optional(&state.database, *uuid).await? else {
                continue;
            };
            let variables = NestEggVariable::all_by_egg_uuid(&state.database, egg.uuid)
                .await?
                .into_iter()
                .filter(|variable| variable.user_viewable && variable.user_editable)
                .map(|variable| CatalogVariable {
                    env_variable: variable.env_variable.to_string(),
                    name: variable.name.to_string(),
                    description: variable.description.map(|value| value.to_string()),
                    default_value: if variable.secret {
                        None
                    } else {
                        variable.default_value
                    },
                    secret: variable.secret,
                    rules: variable
                        .rules
                        .into_iter()
                        .map(|rule| rule.to_string())
                        .collect(),
                })
                .collect();
            eggs.push(CatalogEgg {
                uuid: egg.uuid,
                name: egg.name.to_string(),
                resource_defaults: settings.resource_defaults_for(egg.uuid),
                variables,
            });
        }
        for uuid in &settings.allowed_location_uuids {
            let Some(location) = Location::by_uuid_optional(&state.database, *uuid).await? else {
                continue;
            };
            locations.push(CatalogLocation {
                uuid: location.uuid,
                name: location.name.to_string(),
                description: location.description.map(|value| value.to_string()),
            });
        }
    }

    Ok(CatalogResponse {
        enabled,
        quota,
        usage,
        remaining,
        per_server: settings.per_server,
        fixed: settings.fixed,
        eggs,
        locations,
    })
}

mod catalog_get {
    use super::*;

    #[utoipa::path(get, path = "/catalog", responses(
        (status = OK, body = inline(CatalogResponse)),
    ))]
    pub async fn route(
        state: GetState,
        permissions: GetPermissionManager,
        user: GetUser,
    ) -> ApiResponseResult {
        permissions.has_user_permission("self-service.read")?;
        let settings = get_settings(&*state.settings.get().await?)?;
        let catalog = build_catalog(&state, &user, settings).await?;
        ApiResponse::new_serialized(catalog).ok()
    }
}

#[derive(ToSchema, Deserialize)]
pub struct PayloadVariable {
    #[schema(min_length = 1, max_length = 255)]
    pub env_variable: String,
    #[schema(max_length = 4096)]
    pub value: String,
}

#[derive(ToSchema, Deserialize)]
pub struct CreatePayload {
    #[schema(min_length = 3, max_length = 255)]
    pub name: String,
    #[schema(max_length = 1024)]
    pub description: Option<String>,
    pub egg_uuid: uuid::Uuid,
    pub location_uuid: uuid::Uuid,
    #[schema(minimum = 1)]
    pub cpu: i32,
    #[schema(minimum = 1)]
    pub memory_mib: i64,
    pub variables: Vec<PayloadVariable>,
}

#[derive(ToSchema, Serialize)]
pub struct CreateResponseServer {
    pub uuid: uuid::Uuid,
    pub uuid_short: String,
    pub name: String,
}

#[derive(ToSchema, Serialize)]
pub struct CreateResponse {
    pub server: CreateResponseServer,
}

fn error(message: impl Into<String>, status: StatusCode) -> ApiResponseResult {
    ApiResponse::error(message.into()).with_status(status).ok()
}

fn advisory_key(uuid: uuid::Uuid) -> i64 {
    let value = uuid.as_u128();
    ((value >> 64) as u64 ^ value as u64) as i64
}

mod server_post {
    use super::*;

    fn validate_payload(data: &CreatePayload, settings: &ExtensionSettingsData) -> Option<String> {
        if !(3..=255).contains(&data.name.chars().count()) {
            return Some("name must be between 3 and 255 characters".into());
        }
        if data
            .description
            .as_ref()
            .is_some_and(|value| value.len() > 1024)
        {
            return Some("description cannot exceed 1024 bytes".into());
        }
        if !(settings.per_server.cpu_min..=settings.per_server.cpu_max).contains(&data.cpu) {
            return Some(format!(
                "CPU must be between {} and {} percent",
                settings.per_server.cpu_min, settings.per_server.cpu_max
            ));
        }
        if !(settings.per_server.memory_min_mib..=settings.per_server.memory_max_mib)
            .contains(&data.memory_mib)
        {
            return Some(format!(
                "memory must be between {} and {} MiB",
                settings.per_server.memory_min_mib, settings.per_server.memory_max_mib
            ));
        }
        if data.variables.len() > 100 {
            return Some("too many Egg variables".into());
        }
        None
    }

    #[utoipa::path(post, path = "/servers", responses(
        (status = OK, body = inline(CreateResponse)),
        (status = BAD_REQUEST, body = ApiError),
        (status = CONFLICT, body = ApiError),
    ), request_body = inline(CreatePayload))]
    pub async fn route(
        state: GetState,
        permissions: GetPermissionManager,
        user: GetUser,
        activity_logger: GetUserActivityLogger,
        shared::Payload(data): shared::Payload<CreatePayload>,
    ) -> ApiResponseResult {
        permissions.has_user_permission("self-service.create")?;
        let settings = get_settings(&*state.settings.get().await?)?;
        let quota = settings.effective_quota(&user);

        if !settings.enabled || !quota.enabled || user.suspended {
            return error(
                "self-service server creation is disabled",
                StatusCode::FORBIDDEN,
            );
        }
        if let Some(message) = validate_payload(&data, &settings) {
            return error(message, StatusCode::BAD_REQUEST);
        }
        if !settings.allowed_egg_uuids.contains(&data.egg_uuid) {
            return error("the selected Egg is not allowed", StatusCode::BAD_REQUEST);
        }
        if !settings
            .allowed_location_uuids
            .contains(&data.location_uuid)
        {
            return error(
                "the selected Location is not allowed",
                StatusCode::BAD_REQUEST,
            );
        }

        let mut lock_transaction = state.database.write().begin().await?;
        sqlx::query("SELECT pg_advisory_xact_lock($1)")
            .bind(advisory_key(user.uuid))
            .execute(&mut *lock_transaction)
            .await?;

        let usage = resource_usage(&mut *lock_transaction, user.uuid).await?;
        let remaining = calculate_remaining(&quota, usage);
        if remaining.servers < 1
            || remaining.cpu < i64::from(data.cpu)
            || remaining.memory_mib < data.memory_mib
        {
            return error(
                "the requested server exceeds your remaining quota",
                StatusCode::CONFLICT,
            );
        }

        let Some(egg) = NestEgg::by_uuid_optional(&state.database, data.egg_uuid).await? else {
            return error("the selected Egg no longer exists", StatusCode::BAD_REQUEST);
        };
        if Location::by_uuid_optional(&state.database, data.location_uuid)
            .await?
            .is_none()
        {
            return error(
                "the selected Location no longer exists",
                StatusCode::BAD_REQUEST,
            );
        }

        let variables = NestEggVariable::all_by_egg_uuid(&state.database, egg.uuid).await?;
        let mut seen = HashSet::new();
        for supplied in &data.variables {
            if supplied.env_variable.is_empty()
                || supplied.env_variable.len() > 255
                || supplied.value.len() > 4096
            {
                return error("an Egg variable is invalid", StatusCode::BAD_REQUEST);
            }
            if !seen.insert(supplied.env_variable.as_str()) {
                return error("duplicate Egg variable", StatusCode::BAD_REQUEST);
            }
            if !variables.iter().any(|variable| {
                variable.env_variable == supplied.env_variable
                    && variable.user_viewable
                    && variable.user_editable
            }) {
                return error(
                    format!(
                        "Egg variable is not user-editable: {}",
                        supplied.env_variable
                    ),
                    StatusCode::BAD_REQUEST,
                );
            }
        }

        let mut validator_variables = HashMap::new();
        for variable in &variables {
            let value = data
                .variables
                .iter()
                .find(|supplied| supplied.env_variable == variable.env_variable)
                .map_or_else(
                    || variable.default_value.as_deref().unwrap_or(""),
                    |supplied| supplied.value.as_str(),
                );
            validator_variables.insert(
                variable.env_variable.as_str(),
                (variable.rules.as_slice(), value),
            );
        }
        let validator = match rule_validator::Validator::new(validator_variables) {
            Ok(validator) => validator,
            Err(error_value) => return error(error_value.to_string(), StatusCode::BAD_REQUEST),
        };
        if let Err(error_value) = validator.validate() {
            return error(error_value.to_string(), StatusCode::BAD_REQUEST);
        }

        let startup = egg
            .startup_commands
            .get("Default")
            .or_else(|| egg.startup_commands.values().next())
            .cloned();
        let image = egg.docker_images.values().next().cloned();
        let (Some(startup), Some(image)) = (startup, image) else {
            return error(
                "the selected Egg has no startup command or Docker image",
                StatusCode::BAD_REQUEST,
            );
        };

        let limits = AdminApiServerLimits {
            cpu: data.cpu,
            memory: data.memory_mib,
            memory_overhead: settings.fixed.memory_overhead_mib,
            swap: settings.fixed.swap_mib,
            disk: settings.fixed.disk_mib,
            io_weight: settings.fixed.io_weight,
            bandwidth: None,
        };
        let nodes = Node::by_location_uuids_most_eligible(
            &state.database,
            &[data.location_uuid],
            limits,
            false,
            0.5,
            0.5,
        )
        .await?;

        let configurations = EggConfiguration::all_cached(&state.database).await?;
        let (candidates, mut allocation_error) = match allocation_candidates(
            &configurations,
            nodes.into_iter().map(|node| {
                let target = EggConfigurationTarget::new(&egg, &node);
                (node, target)
            }),
        ) {
            Ok(candidates) => (candidates, None),
            Err(message) => (Vec::new(), Some(message.to_string())),
        };

        let mut chosen_node_uuid = None;
        let mut allocation_uuid = None;
        let mut allocation_uuids = Vec::new();
        let mut deployment_variables = HashMap::new();
        for (node, deployment) in &candidates {
            deployment_variables.clear();
            match NodeAllocation::get_from_deployment
                .for_new_server((&state.0, deployment, node, &mut deployment_variables))
                .await
            {
                Ok((primary, additional))
                    if primary.is_some() && additional.len() == deployment.additional.len() =>
                {
                    chosen_node_uuid = Some(node.uuid);
                    allocation_uuid = primary;
                    allocation_uuids = additional;
                    break;
                }
                Ok(_) => {
                    allocation_error = Some(
                        "the Egg requires a primary Allocation and all additional Allocations"
                            .to_string(),
                    )
                }
                Err(shared::database::DatabaseError::Any(error_value)) => {
                    allocation_error = Some(error_value.to_string());
                }
                Err(error_value) => return ApiResponse::from(error_value).ok(),
            }
        }

        let Some(node_uuid) = chosen_node_uuid else {
            let blocker = Node::find_deployment_blocker(
                &state.database,
                &[data.location_uuid],
                limits,
                false,
                0.5,
            )
            .await?;
            let message = blocker
                .map(|value| value.message().to_string())
                .or(allocation_error)
                .unwrap_or_else(|| "no eligible node or Allocation is available".into());
            return error(
                format!("could not deploy server: {message}"),
                StatusCode::BAD_REQUEST,
            );
        };

        let mut server_variables = HashMap::new();
        for supplied in &data.variables {
            if let Some(variable) = variables
                .iter()
                .find(|variable| variable.env_variable == supplied.env_variable)
            {
                server_variables.insert(variable.uuid, supplied.value.clone().into());
            }
        }
        for (env_variable, value) in deployment_variables {
            if let Some(variable) = variables
                .iter()
                .find(|variable| variable.env_variable == env_variable)
            {
                server_variables.insert(variable.uuid, value);
            }
        }

        let feature_limits = ApiServerFeatureLimits {
            allocations: settings.fixed.allocations,
            databases: settings.fixed.databases,
            backups: settings.fixed.backups,
            schedules: settings.fixed.schedules,
            __overlay: schema_extension_core::ExtensionOverlay::new(),
        };
        let options = CreateServerOptions {
            node_uuid,
            owner_uuid: user.uuid,
            egg_uuid: egg.uuid,
            backup_configuration_uuid: None,
            allocation_uuid,
            allocation_uuids: allocation_uuids.clone(),
            start_on_completion: true,
            skip_installer: false,
            external_id: None,
            name: data.name.clone().into(),
            description: data.description.clone().map(Into::into),
            limits,
            pinned_cpus: Vec::new(),
            startup,
            image,
            labels: Default::default(),
            timezone: None,
            trash: None,
            hugepages_passthrough_enabled: false,
            kvm_passthrough_enabled: false,
            feature_limits,
            variables: server_variables,
        };

        let server = match Server::create(&state, options).await {
            Ok(server) => server,
            Err(error_value) => return ApiResponse::from(error_value).ok(),
        };
        drop(lock_transaction);

        activity_logger
            .log(
                "server:self-service.create",
                serde_json::json!({
                    "uuid": server.uuid,
                    "node_uuid": node_uuid,
                    "egg_uuid": egg.uuid,
                    "location_uuid": data.location_uuid,
                    "cpu": data.cpu,
                    "memory_mib": data.memory_mib,
                    "allocation_uuid": allocation_uuid,
                    "allocation_uuids": allocation_uuids,
                }),
            )
            .await;

        ApiResponse::new_serialized(CreateResponse {
            server: CreateResponseServer {
                uuid: server.uuid,
                uuid_short: format!("{:08x}", server.uuid_short),
                name: server.name.to_string(),
            },
        })
        .ok()
    }
}

#[derive(ToSchema, Deserialize)]
pub struct DeletePayload {
    #[schema(min_length = 1, max_length = 255)]
    pub confirm_name: String,
}

#[derive(ToSchema, Serialize)]
pub struct DeleteResponse {}

fn confirmation_matches(server_name: &str, confirm_name: &str) -> bool {
    server_name == confirm_name
}

mod server_delete {
    use super::*;

    #[utoipa::path(delete, path = "/servers/{server_uuid}", responses(
        (status = OK, body = inline(DeleteResponse)),
        (status = BAD_REQUEST, body = ApiError),
        (status = FORBIDDEN, body = ApiError),
        (status = NOT_FOUND, body = ApiError),
        (status = EXPECTATION_FAILED, body = ApiError),
    ), params(
        (
            "server_uuid" = uuid::Uuid,
            Path,
            description = "The server ID",
            example = "123e4567-e89b-12d3-a456-426614174000",
        ),
    ), request_body = inline(DeletePayload))]
    pub async fn route(
        state: GetState,
        permissions: GetPermissionManager,
        user: GetUser,
        activity_logger: GetUserActivityLogger,
        Path(server_uuid): Path<uuid::Uuid>,
        shared::Payload(data): shared::Payload<DeletePayload>,
    ) -> ApiResponseResult {
        permissions.has_user_permission("self-service.delete")?;

        if user.suspended {
            return error(
                "suspended accounts cannot delete servers",
                StatusCode::FORBIDDEN,
            );
        }

        let Some(server) = Server::by_uuid_optional(&state.database, server_uuid).await? else {
            return error("server not found", StatusCode::NOT_FOUND);
        };
        if server.owner.uuid != user.uuid {
            return error("server not found", StatusCode::NOT_FOUND);
        }
        if !confirmation_matches(server.name.as_str(), data.confirm_name.as_str()) {
            return error(
                "the confirmation name does not match the server name",
                StatusCode::BAD_REQUEST,
            );
        }

        let backups = ServerBackup::all_by_server_uuid(&state.database, server.uuid).await?;
        let backup_count = backups.len();

        if let Err(error_value) = server.delete(&state, Default::default()).await {
            tracing::error!(server = %server.uuid, "failed to delete self-service server: {error_value:?}");
            let (message, status) = shared::response::extract_readable_message(&error_value)
                .unwrap_or_else(|| (error_value.to_string(), StatusCode::EXPECTATION_FAILED));
            return error(format!("failed to delete server: {message}"), status);
        }

        for backup in backups {
            let backup_uuid = backup.uuid;
            if let Err(error_value) = backup.delete(&state, Default::default()).await {
                tracing::error!(
                    server = %server.uuid,
                    backup = %backup_uuid,
                    "failed to delete backup during self-service server deletion: {error_value:?}"
                );
                let (message, status) = shared::response::extract_readable_message(&error_value)
                    .unwrap_or_else(|| (error_value.to_string(), StatusCode::EXPECTATION_FAILED));
                return error(format!("failed to delete backup: {message}"), status);
            }
        }

        activity_logger
            .log(
                "server:self-service.delete",
                serde_json::json!({
                    "uuid": server.uuid,
                    "name": server.name,
                    "backups": backup_count,
                }),
            )
            .await;

        ApiResponse::new_serialized(DeleteResponse {}).ok()
    }
}

pub fn router(state: &State) -> OpenApiRouter<State> {
    OpenApiRouter::new()
        .routes(routes!(catalog_get::route))
        .routes(routes!(server_post::route))
        .routes(routes!(server_delete::route))
        .with_state(state.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(node: u128, location: u128) -> EggConfigurationTarget {
        EggConfigurationTarget {
            egg_uuid: uuid::Uuid::from_u128(1),
            nest_uuid: uuid::Uuid::from_u128(2),
            node_uuid: uuid::Uuid::from_u128(node),
            location_uuid: uuid::Uuid::from_u128(location),
        }
    }

    fn allocation_configuration(matcher: serde_json::Value, port: u16) -> EggConfiguration {
        serde_json::from_value(serde_json::json!({
            "uuid": uuid::Uuid::from_u128(u128::from(port)),
            "name": "test deployment",
            "description": null,
            "order": 0,
            "matcher": matcher,
            "config_allocations": {
                "deployment": {
                    "dedicated": false,
                    "primary": {
                        "start_port": port,
                        "end_port": port,
                        "assign_to_variable": "SERVER_PORT"
                    },
                    "additional": [{
                        "mode": { "type": "add_primary", "value": 1 },
                        "assign_to_variable": "QUERY_PORT"
                    }]
                }
            },
            "config_startup": null,
            "config_routes": null,
            "config_features": null,
            "created": "2026-10-13T00:00:00",
            "extension_data": []
        }))
        .expect("valid panel 1.2.5 configuration fixture")
    }

    #[test]
    fn allocation_rules_follow_egg_node_and_location() {
        let configurations = vec![
            allocation_configuration(serde_json::json!({ "type": "all" }), 25565),
            allocation_configuration(
                serde_json::json!({
                    "type": "and",
                    "matchers": [
                        { "type": "eggs", "eggs": [uuid::Uuid::from_u128(1)] },
                        { "type": "locations", "locations": [uuid::Uuid::from_u128(20)] }
                    ]
                }),
                27015,
            ),
            allocation_configuration(
                serde_json::json!({ "type": "nodes", "nodes": [uuid::Uuid::from_u128(3)] }),
                28015,
            ),
        ];
        let candidates = allocation_candidates(
            &configurations,
            [
                ("node rule", target(3, 20)),
                ("location rule", target(4, 20)),
                ("global rule", target(5, 21)),
            ],
        )
        .unwrap();
        let selected: Vec<_> = candidates
            .iter()
            .map(|(node, deployment)| (*node, deployment.primary.as_ref().unwrap().start_port))
            .collect();
        assert_eq!(
            selected,
            [
                ("node rule", 28015),
                ("location rule", 27015),
                ("global rule", 25565)
            ]
        );
        for (_, deployment) in candidates {
            assert_eq!(
                deployment.primary.unwrap().assign_to_variable.as_deref(),
                Some("SERVER_PORT")
            );
            assert_eq!(deployment.additional.len(), 1);
            assert_eq!(
                deployment.additional[0].assign_to_variable.as_deref(),
                Some("QUERY_PORT")
            );
        }
    }

    #[test]
    fn allocation_candidates_skip_unconfigured_nodes_and_preserve_order() {
        let configurations = vec![allocation_configuration(
            serde_json::json!({ "type": "locations", "locations": [uuid::Uuid::from_u128(20)] }),
            25565,
        )];
        let candidates = allocation_candidates(
            &configurations,
            [
                ("unconfigured", target(3, 21)),
                ("first available", target(4, 20)),
                ("next available", target(5, 20)),
            ],
        )
        .unwrap();
        let nodes: Vec<_> = candidates.iter().map(|(node, _)| *node).collect();
        assert_eq!(nodes, ["first available", "next available"]);
    }

    #[test]
    fn allocation_candidates_reject_all_unconfigured_nodes() {
        let configurations = vec![allocation_configuration(
            serde_json::json!({ "type": "eggs", "eggs": [uuid::Uuid::from_u128(99)] }),
            25565,
        )];
        let result =
            allocation_candidates(&configurations, [(3, target(3, 20)), (4, target(4, 21))]);
        assert_eq!(
            result.err(),
            Some("the selected Egg has no deployment Allocation configuration on eligible nodes")
        );
    }

    #[test]
    fn allocation_candidates_reject_an_empty_candidate_list() {
        let result = allocation_candidates::<uuid::Uuid>(&[], []);
        assert!(result.is_err());
    }

    #[test]
    fn unlimited_resources_exhaust_finite_quota() {
        let quota = Quota::default();
        let remaining = calculate_remaining(
            &quota,
            ResourceUsage {
                has_unlimited_cpu: true,
                has_unlimited_memory: true,
                ..ResourceUsage::default()
            },
        );
        assert_eq!(remaining.cpu, 0);
        assert_eq!(remaining.memory_mib, 0);
    }

    #[test]
    fn remaining_resources_saturate_at_zero() {
        let quota = Quota::default();
        let remaining = calculate_remaining(
            &quota,
            ResourceUsage {
                servers: 5,
                cpu: 500,
                memory_mib: 8192,
                ..ResourceUsage::default()
            },
        );
        assert_eq!(remaining.servers, 0);
        assert_eq!(remaining.cpu, 0);
        assert_eq!(remaining.memory_mib, 0);
    }

    #[test]
    fn deletion_confirmation_requires_an_exact_name_match() {
        assert!(confirmation_matches("My Server", "My Server"));
        assert!(!confirmation_matches("My Server", "my server"));
        assert!(!confirmation_matches("My Server", "My Server "));
    }
}
