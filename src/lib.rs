use indexmap::IndexMap;
use shared::{
    State,
    extensions::{
        Extension, ExtensionPermissionsBuilder, ExtensionRouteBuilder,
        settings as extension_settings,
    },
    permissions::PermissionGroup,
};
use std::sync::Arc;

mod routes;
mod settings;
mod settings_data {
    pub use crate::settings::*;
}

pub const PACKAGE_NAME: &str = "ily.gfs.selfservice";

#[derive(Default)]
pub struct ExtensionStruct;

#[async_trait::async_trait]
impl Extension for ExtensionStruct {
    async fn initialize(&mut self, _state: State) {
        tracing::info!(
            extension = PACKAGE_NAME,
            "self-service server extension initialized"
        );
    }

    async fn initialize_router(
        &mut self,
        state: State,
        builder: ExtensionRouteBuilder,
    ) -> ExtensionRouteBuilder {
        builder
            .add_admin_api_router(|router| {
                router.nest(
                    "/extensions/ily.gfs.selfservice",
                    routes::admin::router(&state),
                )
            })
            .add_client_api_router(|router| {
                router.nest(
                    "/extensions/ily.gfs.selfservice",
                    routes::client::router(&state),
                )
            })
    }

    async fn initialize_permissions(
        &mut self,
        _state: State,
        builder: ExtensionPermissionsBuilder,
    ) -> ExtensionPermissionsBuilder {
        builder.add_user_permission_group(
            "self-service",
            PermissionGroup {
                description: "Permissions for self-service server provisioning.",
                permissions: IndexMap::from([
                    (
                        "read",
                        "Allows viewing the self-service server catalog and quota.",
                    ),
                    (
                        "create",
                        "Allows creating servers through the self-service workflow.",
                    ),
                    (
                        "delete",
                        "Allows deleting owned servers through the self-service workflow.",
                    ),
                ]),
            },
        )
    }

    async fn settings_deserializer(
        &self,
        _state: State,
    ) -> extension_settings::ExtensionSettingsDeserializer {
        Arc::new(crate::settings::ExtensionSettingsDeserializer)
    }
}
