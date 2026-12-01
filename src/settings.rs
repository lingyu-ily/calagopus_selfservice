use serde::{Deserialize, Serialize};
use shared::extensions::settings::{
    ExtensionSettings, SettingsDeserializeExt, SettingsDeserializer, SettingsSerializeExt,
    SettingsSerializer,
};
use std::collections::BTreeMap;
use utoipa::ToSchema;

#[derive(ToSchema, Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Quota {
    pub enabled: bool,
    pub max_servers: i64,
    pub total_cpu: i64,
    pub total_memory_mib: i64,
}

impl Default for Quota {
    fn default() -> Self {
        Self {
            enabled: true,
            max_servers: 1,
            total_cpu: 100,
            total_memory_mib: 1024,
        }
    }
}

#[derive(ToSchema, Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PerServerLimits {
    pub cpu_min: i32,
    pub cpu_default: i32,
    pub cpu_max: i32,
    pub memory_min_mib: i64,
    pub memory_default_mib: i64,
    pub memory_max_mib: i64,
}

impl Default for PerServerLimits {
    fn default() -> Self {
        Self {
            cpu_min: 25,
            cpu_default: 100,
            cpu_max: 100,
            memory_min_mib: 256,
            memory_default_mib: 1024,
            memory_max_mib: 1024,
        }
    }
}

#[derive(ToSchema, Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct EggResourceDefaults {
    pub cpu_default: i32,
    pub memory_default_mib: i64,
}

#[derive(ToSchema, Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct FixedLimits {
    pub disk_mib: i64,
    pub swap_mib: i64,
    pub memory_overhead_mib: i64,
    pub io_weight: Option<i16>,
    pub allocations: i32,
    pub databases: i32,
    pub backups: i32,
    pub schedules: i32,
}

impl Default for FixedLimits {
    fn default() -> Self {
        Self {
            disk_mib: 10 * 1024,
            swap_mib: 0,
            memory_overhead_mib: 0,
            io_weight: None,
            allocations: 1,
            databases: 0,
            backups: 0,
            schedules: 5,
        }
    }
}

#[derive(ToSchema, Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct ExtensionSettingsData {
    pub enabled: bool,
    pub allowed_egg_uuids: Vec<uuid::Uuid>,
    pub allowed_location_uuids: Vec<uuid::Uuid>,
    pub per_server: PerServerLimits,
    #[serde(default)]
    pub egg_resource_defaults: BTreeMap<uuid::Uuid, EggResourceDefaults>,
    pub fixed: FixedLimits,
    pub global_quota: Quota,
    pub role_quotas: BTreeMap<uuid::Uuid, Quota>,
    pub user_quotas: BTreeMap<uuid::Uuid, Quota>,
}

impl ExtensionSettingsData {
    pub fn resource_defaults_for(&self, egg_uuid: uuid::Uuid) -> EggResourceDefaults {
        self.egg_resource_defaults
            .get(&egg_uuid)
            .cloned()
            .unwrap_or(EggResourceDefaults {
                cpu_default: self.per_server.cpu_default,
                memory_default_mib: self.per_server.memory_default_mib,
            })
    }

    pub fn effective_quota(&self, user: &shared::models::user::User) -> Quota {
        self.effective_quota_for(user.uuid, user.role.as_ref().map(|role| role.uuid))
    }

    fn effective_quota_for(&self, user_uuid: uuid::Uuid, role_uuid: Option<uuid::Uuid>) -> Quota {
        if let Some(quota) = self.user_quotas.get(&user_uuid) {
            return quota.clone();
        }

        if let Some(role_uuid) = role_uuid
            && let Some(quota) = self.role_quotas.get(&role_uuid)
        {
            return quota.clone();
        }

        self.global_quota.clone()
    }

    pub fn validate(&self) -> Result<(), String> {
        let limits = &self.per_server;
        if limits.cpu_min <= 0
            || limits.cpu_default < limits.cpu_min
            || limits.cpu_default > limits.cpu_max
        {
            return Err("CPU limits must satisfy 0 < min <= default <= max".into());
        }
        if limits.memory_min_mib <= 0
            || limits.memory_default_mib < limits.memory_min_mib
            || limits.memory_default_mib > limits.memory_max_mib
        {
            return Err("memory limits must satisfy 0 < min <= default <= max".into());
        }
        for (egg_uuid, defaults) in &self.egg_resource_defaults {
            if !self.allowed_egg_uuids.contains(egg_uuid) {
                return Err(format!(
                    "resource defaults require an allowed Egg: {egg_uuid}"
                ));
            }
            if !(limits.cpu_min..=limits.cpu_max).contains(&defaults.cpu_default) {
                return Err(format!(
                    "CPU default for Egg {egg_uuid} must be between {} and {}%",
                    limits.cpu_min, limits.cpu_max
                ));
            }
            if !(limits.memory_min_mib..=limits.memory_max_mib)
                .contains(&defaults.memory_default_mib)
            {
                return Err(format!(
                    "memory default for Egg {egg_uuid} must be between {} and {} MiB",
                    limits.memory_min_mib, limits.memory_max_mib
                ));
            }
        }
        if self.fixed.disk_mib <= 0
            || self.fixed.swap_mib < -1
            || self.fixed.memory_overhead_mib < 0
            || self
                .fixed
                .io_weight
                .is_some_and(|weight| !(0..=1000).contains(&weight))
        {
            return Err("fixed resource limits are invalid".into());
        }
        if [
            self.fixed.allocations,
            self.fixed.databases,
            self.fixed.backups,
            self.fixed.schedules,
        ]
        .into_iter()
        .any(|value| value < 0)
        {
            return Err("feature limits cannot be negative".into());
        }
        if self.enabled
            && (self.allowed_egg_uuids.is_empty() || self.allowed_location_uuids.is_empty())
        {
            return Err("enabled self-service requires at least one Egg and Location".into());
        }

        for quota in std::iter::once(&self.global_quota)
            .chain(self.role_quotas.values())
            .chain(self.user_quotas.values())
        {
            if quota.max_servers < 0 || quota.total_cpu <= 0 || quota.total_memory_mib <= 0 {
                return Err(
                    "quota totals must be positive and max_servers cannot be negative".into(),
                );
            }
            if quota.enabled
                && (quota.total_cpu < i64::from(limits.cpu_min)
                    || quota.total_memory_mib < limits.memory_min_mib)
            {
                return Err("enabled quotas must fit at least one minimum-size server".into());
            }
        }

        Ok(())
    }
}

#[async_trait::async_trait]
impl SettingsSerializeExt for ExtensionSettingsData {
    async fn serialize(
        &self,
        serializer: SettingsSerializer,
    ) -> Result<SettingsSerializer, anyhow::Error> {
        Ok(serializer.write_serde_setting("policy", self)?)
    }
}

pub struct ExtensionSettingsDeserializer;

#[async_trait::async_trait]
impl SettingsDeserializeExt for ExtensionSettingsDeserializer {
    async fn deserialize_boxed(
        &self,
        deserializer: SettingsDeserializer<'_>,
    ) -> Result<ExtensionSettings, anyhow::Error> {
        let settings = match deserializer.read_raw_setting("policy") {
            Some(raw) => serde_json::from_str(raw)?,
            None => ExtensionSettingsData::default(),
        };

        Ok(Box::new(settings))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_safe_and_disabled() {
        let settings = ExtensionSettingsData::default();
        assert!(!settings.enabled);
        assert_eq!(settings.global_quota.max_servers, 1);
        assert_eq!(settings.fixed.disk_mib, 10 * 1024);
        assert!(settings.validate().is_ok());
    }

    #[test]
    fn enabled_settings_require_allowlists() {
        let settings = ExtensionSettingsData {
            enabled: true,
            ..ExtensionSettingsData::default()
        };
        assert!(settings.validate().is_err());
    }

    #[test]
    fn invalid_resource_ranges_are_rejected() {
        let mut settings = ExtensionSettingsData::default();
        settings.per_server.cpu_default = 101;
        assert!(settings.validate().is_err());
    }

    #[test]
    fn legacy_settings_use_global_resource_defaults() {
        let mut legacy = serde_json::to_value(ExtensionSettingsData::default()).unwrap();
        legacy
            .as_object_mut()
            .unwrap()
            .remove("egg_resource_defaults");
        let settings: ExtensionSettingsData = serde_json::from_value(legacy).unwrap();
        assert!(settings.egg_resource_defaults.is_empty());
        assert_eq!(
            settings.resource_defaults_for(uuid::Uuid::from_u128(1)),
            EggResourceDefaults {
                cpu_default: 100,
                memory_default_mib: 1024
            }
        );
        assert!(settings.validate().is_ok());
    }

    #[test]
    fn egg_defaults_override_and_removal_restores_global_defaults() {
        let egg_uuid = uuid::Uuid::from_u128(1);
        let mut settings = ExtensionSettingsData::default();
        settings.allowed_egg_uuids.push(egg_uuid);
        let defaults = EggResourceDefaults {
            cpu_default: 75,
            memory_default_mib: 768,
        };
        settings
            .egg_resource_defaults
            .insert(egg_uuid, defaults.clone());
        assert!(settings.validate().is_ok());
        assert_eq!(settings.resource_defaults_for(egg_uuid), defaults);
        assert_eq!(
            settings.resource_defaults_for(uuid::Uuid::from_u128(2)),
            EggResourceDefaults {
                cpu_default: 100,
                memory_default_mib: 1024
            }
        );
        let restored: ExtensionSettingsData =
            serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert_eq!(restored, settings);
        settings.egg_resource_defaults.remove(&egg_uuid);
        assert_eq!(settings.resource_defaults_for(egg_uuid).cpu_default, 100);
    }

    #[test]
    fn egg_defaults_require_an_allowed_egg() {
        let egg_uuid = uuid::Uuid::from_u128(1);
        let mut settings = ExtensionSettingsData::default();
        settings.egg_resource_defaults.insert(
            egg_uuid,
            EggResourceDefaults {
                cpu_default: 100,
                memory_default_mib: 1024,
            },
        );
        assert_eq!(
            settings.validate().unwrap_err(),
            format!("resource defaults require an allowed Egg: {egg_uuid}")
        );
    }

    #[test]
    fn egg_defaults_must_fit_global_ranges() {
        let egg_uuid = uuid::Uuid::from_u128(1);
        let mut settings = ExtensionSettingsData::default();
        settings.allowed_egg_uuids.push(egg_uuid);
        for cpu in [-1, 0, 24, 101] {
            settings.egg_resource_defaults.insert(
                egg_uuid,
                EggResourceDefaults {
                    cpu_default: cpu,
                    memory_default_mib: 1024,
                },
            );
            assert!(
                settings
                    .validate()
                    .unwrap_err()
                    .contains("CPU default for Egg")
            );
        }
        for memory in [-1, 0, 255, 1025] {
            settings.egg_resource_defaults.insert(
                egg_uuid,
                EggResourceDefaults {
                    cpu_default: 100,
                    memory_default_mib: memory,
                },
            );
            assert!(
                settings
                    .validate()
                    .unwrap_err()
                    .contains("memory default for Egg")
            );
        }
        for (cpu, memory) in [(25, 256), (100, 1024)] {
            settings.egg_resource_defaults.insert(
                egg_uuid,
                EggResourceDefaults {
                    cpu_default: cpu,
                    memory_default_mib: memory,
                },
            );
            assert!(settings.validate().is_ok());
        }
        settings.per_server.cpu_max = 50;
        settings.per_server.cpu_default = 50;
        assert!(
            settings
                .validate()
                .unwrap_err()
                .contains("CPU default for Egg")
        );
    }

    #[test]
    fn egg_defaults_reject_fractional_and_incomplete_values() {
        for value in [
            serde_json::json!({"cpu_default": 50.5, "memory_default_mib": 512}),
            serde_json::json!({"cpu_default": 50, "memory_default_mib": 512.5}),
            serde_json::json!({"cpu_default": 50}),
            serde_json::json!({"memory_default_mib": 512}),
        ] {
            assert!(serde_json::from_value::<EggResourceDefaults>(value).is_err());
        }
    }

    #[test]
    fn quota_precedence_is_user_then_role_then_global() {
        let user_uuid = uuid::Uuid::from_u128(1);
        let role_uuid = uuid::Uuid::from_u128(2);
        let mut settings = ExtensionSettingsData::default();
        settings.global_quota.max_servers = 1;
        settings.role_quotas.insert(
            role_uuid,
            Quota {
                max_servers: 2,
                ..Quota::default()
            },
        );
        settings.user_quotas.insert(
            user_uuid,
            Quota {
                max_servers: 3,
                ..Quota::default()
            },
        );

        assert_eq!(
            settings
                .effective_quota_for(uuid::Uuid::from_u128(3), None)
                .max_servers,
            1
        );
        assert_eq!(
            settings
                .effective_quota_for(uuid::Uuid::from_u128(3), Some(role_uuid))
                .max_servers,
            2
        );
        assert_eq!(
            settings
                .effective_quota_for(user_uuid, Some(role_uuid))
                .max_servers,
            3
        );
    }
}
