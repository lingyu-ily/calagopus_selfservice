use crate::{PACKAGE_NAME, settings_data::ExtensionSettingsData};
use axum::extract::Query;
use serde::{Deserialize, Serialize};
use shared::{
    ApiError, GetState, State,
    models::{ByUuid, location::Location, nest_egg::NestEgg, role::Role, user::User},
    response::{ApiResponse, ApiResponseResult},
};
use sqlx::Row;
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};

#[derive(ToSchema, Serialize)]
struct SettingsResponse {
    settings: ExtensionSettingsData,
}

fn current_settings(
    settings: &shared::settings::AppSettings,
) -> Result<ExtensionSettingsData, anyhow::Error> {
    Ok(settings
        .get_extension_settings::<ExtensionSettingsData>(PACKAGE_NAME)?
        .clone())
}

mod settings_get {
    use super::*;
    use shared::models::user::GetPermissionManager;

    #[utoipa::path(get, path = "/settings", responses(
        (status = OK, body = inline(SettingsResponse)),
    ))]
    pub async fn route(state: GetState, permissions: GetPermissionManager) -> ApiResponseResult {
        permissions.has_admin_permission("extensions.manage")?;
        let settings = current_settings(&*state.settings.get().await?)?;
        ApiResponse::new_serialized(SettingsResponse { settings }).ok()
    }
}

mod settings_put {
    use super::*;
    use axum::http::StatusCode;
    use shared::models::{admin_activity::GetAdminActivityLogger, user::GetPermissionManager};

    async fn validate_relations(
        state: &State,
        settings: &ExtensionSettingsData,
    ) -> Result<(), ApiResponse> {
        for uuid in &settings.allowed_egg_uuids {
            if NestEgg::by_uuid_optional(&state.database, *uuid)
                .await
                .map_err(ApiResponse::from)?
                .is_none()
            {
                return Err(ApiResponse::error(format!("Egg not found: {uuid}"))
                    .with_status(StatusCode::BAD_REQUEST));
            }
        }
        for uuid in &settings.allowed_location_uuids {
            if Location::by_uuid_optional(&state.database, *uuid)
                .await
                .map_err(ApiResponse::from)?
                .is_none()
            {
                return Err(ApiResponse::error(format!("Location not found: {uuid}"))
                    .with_status(StatusCode::BAD_REQUEST));
            }
        }
        for uuid in settings.role_quotas.keys() {
            if Role::by_uuid_optional(&state.database, *uuid)
                .await
                .map_err(ApiResponse::from)?
                .is_none()
            {
                return Err(ApiResponse::error(format!("Role not found: {uuid}"))
                    .with_status(StatusCode::BAD_REQUEST));
            }
        }
        for uuid in settings.user_quotas.keys() {
            if User::by_uuid_optional(&state.database, *uuid)
                .await
                .map_err(ApiResponse::from)?
                .is_none()
            {
                return Err(ApiResponse::error(format!("User not found: {uuid}"))
                    .with_status(StatusCode::BAD_REQUEST));
            }
        }
        Ok(())
    }

    #[utoipa::path(put, path = "/settings", responses(
        (status = OK, body = inline(SettingsResponse)),
        (status = BAD_REQUEST, body = ApiError),
    ), request_body = inline(ExtensionSettingsData))]
    pub async fn route(
        state: GetState,
        permissions: GetPermissionManager,
        activity_logger: GetAdminActivityLogger,
        shared::Payload(data): shared::Payload<ExtensionSettingsData>,
    ) -> ApiResponseResult {
        permissions.has_admin_permission("extensions.manage")?;

        if let Err(error) = data.validate() {
            return ApiResponse::error(error)
                .with_status(StatusCode::BAD_REQUEST)
                .ok();
        }
        if let Err(response) = validate_relations(&state, &data).await {
            return response.ok();
        }

        let mut app_settings = state.settings.get_mut().await?;
        *app_settings.get_mut_extension_settings::<ExtensionSettingsData>(PACKAGE_NAME)? =
            data.clone();
        app_settings.save().await?;

        activity_logger
            .log(
                "settings:extensions.update",
                serde_json::json!({
                    "extension": PACKAGE_NAME,
                    "settings": data,
                }),
            )
            .await;

        ApiResponse::new_serialized(SettingsResponse { settings: data }).ok()
    }
}

#[derive(ToSchema, Serialize)]
pub struct OptionItem {
    uuid: uuid::Uuid,
    label: String,
}

#[derive(ToSchema, Serialize)]
struct OptionsResponse {
    items: Vec<OptionItem>,
    total: i64,
    page: i64,
    per_page: i64,
}

#[derive(ToSchema, Deserialize)]
struct OptionsQuery {
    #[serde(rename = "type")]
    kind: String,
    search: Option<String>,
    #[serde(default = "default_page")]
    page: i64,
    #[serde(default = "default_per_page")]
    per_page: i64,
}

const fn default_page() -> i64 {
    1
}

const fn default_per_page() -> i64 {
    100
}

mod options_get {
    use super::*;
    use axum::http::StatusCode;
    use shared::models::user::GetPermissionManager;

    #[utoipa::path(get, path = "/options", responses(
        (status = OK, body = inline(OptionsResponse)),
        (status = BAD_REQUEST, body = ApiError),
    ), params(
        ("type" = String, Query, description = "eggs, locations, roles, or users"),
        ("search" = Option<String>, Query),
        ("page" = i64, Query),
        ("per_page" = i64, Query),
    ))]
    pub async fn route(
        state: GetState,
        permissions: GetPermissionManager,
        Query(params): Query<OptionsQuery>,
    ) -> ApiResponseResult {
        permissions.has_admin_permission("extensions.manage")?;

        let page = params.page.max(1);
        let per_page = params.per_page.clamp(1, 100);
        let offset = (page - 1) * per_page;
        let search = params.search.filter(|value| !value.trim().is_empty());

        let sql = match params.kind.as_str() {
            "eggs" => {
                "SELECT nest_eggs.uuid, nests.name || ' / ' || nest_eggs.name AS label, COUNT(*) OVER() AS total_count FROM nest_eggs JOIN nests ON nests.uuid = nest_eggs.nest_uuid WHERE $1::text IS NULL OR nest_eggs.name ILIKE '%' || $1 || '%' OR nests.name ILIKE '%' || $1 || '%' ORDER BY nests.name, nest_eggs.name LIMIT $2 OFFSET $3"
            }
            "locations" => {
                "SELECT locations.uuid, locations.name AS label, COUNT(*) OVER() AS total_count FROM locations WHERE $1::text IS NULL OR locations.name ILIKE '%' || $1 || '%' ORDER BY locations.name LIMIT $2 OFFSET $3"
            }
            "roles" => {
                "SELECT roles.uuid, roles.name AS label, COUNT(*) OVER() AS total_count FROM roles WHERE $1::text IS NULL OR roles.name ILIKE '%' || $1 || '%' ORDER BY roles.name LIMIT $2 OFFSET $3"
            }
            "users" => {
                "SELECT users.uuid, users.username AS label, COUNT(*) OVER() AS total_count FROM users WHERE $1::text IS NULL OR users.username ILIKE '%' || $1 || '%' OR users.email ILIKE '%' || $1 || '%' ORDER BY users.username LIMIT $2 OFFSET $3"
            }
            _ => {
                return ApiResponse::error("type must be eggs, locations, roles, or users")
                    .with_status(StatusCode::BAD_REQUEST)
                    .ok();
            }
        };

        let rows = sqlx::query(sql)
            .bind(search.as_deref())
            .bind(per_page)
            .bind(offset)
            .fetch_all(state.database.read())
            .await?;
        let total = rows
            .first()
            .map(|row| row.try_get("total_count"))
            .transpose()?
            .unwrap_or(0);
        let items = rows
            .into_iter()
            .map(|row| {
                Ok(OptionItem {
                    uuid: row.try_get("uuid")?,
                    label: row.try_get("label")?,
                })
            })
            .collect::<Result<Vec<_>, sqlx::Error>>()?;

        ApiResponse::new_serialized(OptionsResponse {
            items,
            total,
            page,
            per_page,
        })
        .ok()
    }
}

pub fn router(state: &State) -> OpenApiRouter<State> {
    OpenApiRouter::new()
        .routes(routes!(settings_get::route))
        .routes(routes!(settings_put::route))
        .routes(routes!(options_get::route))
        .with_state(state.clone())
}
