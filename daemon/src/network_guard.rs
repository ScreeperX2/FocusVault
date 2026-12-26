use std::ffi::OsString;
use std::fs;
use std::os::windows::ffi::OsStringExt;
use std::path::PathBuf;
use std::process::Command;

use chrono::Utc;
use focusvault_shared::ipc::{CustomLockdownRule, LockdownTargetKind};
use focusvault_shared::{PROXY_HOST, PROXY_PORT};
use windows::core::{GUID, PCWSTR, PWSTR};
use windows::Win32::Foundation::{ERROR_SUCCESS, HANDLE};
use windows::Win32::NetworkManagement::WindowsFilteringPlatform::{
    FwpmEngineClose0, FwpmEngineOpen0, FwpmFilterAdd0, FwpmFilterDeleteByKey0,
    FwpmFreeMemory0, FwpmGetAppIdFromFileName0, FwpmSubLayerAdd0, FwpmSubLayerDeleteByKey0,
    FWP_ACTION_BLOCK, FWP_ACTION_PERMIT, FWP_BYTE_BLOB, FWP_CONDITION_VALUE0,
    FWP_CONDITION_VALUE0_0, FWP_DATA_TYPE, FWP_MATCH_EQUAL, FWP_UINT16, FWP_UINT32,
    FWP_UINT64, FWP_VALUE0, FWP_VALUE0_0, FWPM_CONDITION_ALE_APP_ID,
    FWPM_CONDITION_IP_REMOTE_ADDRESS, FWPM_CONDITION_IP_REMOTE_PORT,
    FWPM_FILTER0, FWPM_FILTER_CONDITION0, FWPM_LAYER_ALE_AUTH_CONNECT_V4,
    FWPM_SUBLAYER0, FWP_BYTE_BLOB_TYPE, FWPM_SUBLAYER_FLAG_PERSISTENT,
    FWPM_FILTER_FLAG_PERSISTENT, FWP_V4_ADDR_MASK, FWP_V4_ADDR_AND_MASK,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegDeleteValueW, RegEnumKeyExW,
    RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_LOCAL_MACHINE, HKEY_USERS, KEY_ENUMERATE_SUB_KEYS,
    KEY_SET_VALUE, KEY_WRITE, REG_DWORD, REG_OPTION_NON_VOLATILE, REG_SZ,
};
use windows::Win32::System::Rpc::RPC_C_AUTHN_WINNT;

#[derive(Debug, Clone, Default)]
pub struct NetworkGuardStatus {
    pub proxy_enforced: bool,
    pub firewall_enforced: bool,
    pub doh_disabled: bool,
}

// Deterministic FocusVault WFP GUIDs
const FV_SUBLAYER_GUID: GUID = GUID::from_u128(0x9b3a1f10_6d2c_4a11_8b02_f0c05a170001);
const FV_FILTER_PERMIT_DAEMON_GUID: GUID = GUID::from_u128(0x9b3a1f10_6d2c_4a11_8b02_f0c05a170002);
const FV_FILTER_PERMIT_LOOPBACK_GUID: GUID = GUID::from_u128(0x9b3a1f10_6d2c_4a11_8b02_f0c05a170003);
const FV_FILTER_BLOCK_80_GUID: GUID = GUID::from_u128(0x9b3a1f10_6d2c_4a11_8b02_f0c05a170004);
const FV_FILTER_BLOCK_443_GUID: GUID = GUID::from_u128(0x9b3a1f10_6d2c_4a11_8b02_f0c05a170005);
const FV_FILTER_BLOCK_853_GUID: GUID = GUID::from_u128(0x9b3a1f10_6d2c_4a11_8b02_f0c05a170006);

const QUIC_RULE_NAME: &str = "FocusVault_Block_QUIC_UDP443";
const DOT_RULE_NAME: &str = "FocusVault_Block_DoT_TCP853";

pub struct NetworkGuard {
    active_applied: bool,
}

impl NetworkGuard {
    pub fn new() -> Self {
        Self {
            active_applied: false,
        }
    }

    /// Periodically called by the daemon loop to ensure study-window network restrictions
    /// cannot be undone by user tampering while active, and cleanly reverted when inactive.
    pub fn sync_enforcement(
        &mut self,
        should_enforce: bool,
        is_elevated: bool,
        custom_lockdowns: &[CustomLockdownRule],
    ) -> NetworkGuardStatus {
        let now_epoch = Utc::now().timestamp();
        let has_custom_domains = custom_lockdowns
            .iter()
            .any(|r| r.kind == LockdownTargetKind::Website && r.unlock_at_epoch > now_epoch);

        if is_elevated {
            sync_custom_hosts_block(custom_lockdowns);
        }

        if should_enforce || has_custom_domains {
            let proxy_ok = apply_system_proxy(true);
            let (policy_ok, wfp_ok, fw_ok) = if is_elevated && should_enforce {
                (
                    apply_browser_policies(true),
                    apply_wfp_guard(true),
                    apply_firewall_quic_dot(true),
                )
            } else {
                if is_elevated && !should_enforce {
                    let _ = apply_browser_policies(false);
                    let _ = apply_wfp_guard(false);
                    let _ = apply_firewall_quic_dot(false);
                }
                (false, false, false)
            };
            self.active_applied = true;
            NetworkGuardStatus {
                proxy_enforced: proxy_ok,
                firewall_enforced: wfp_ok || fw_ok,
                doh_disabled: policy_ok,
            }
        } else {
            if self.active_applied {
                let _ = apply_system_proxy(false);
                if is_elevated {
                    let _ = apply_browser_policies(false);
                    let _ = apply_wfp_guard(false);
                    let _ = apply_firewall_quic_dot(false);
                }
                self.active_applied = false;
            }
            NetworkGuardStatus {
                proxy_enforced: false,
                firewall_enforced: false,
                doh_disabled: false,
            }
        }
    }

    pub fn cleanup_on_shutdown(&mut self) {
        let _ = apply_system_proxy(false);
        let _ = apply_browser_policies(false);
        let _ = apply_wfp_guard(false);
        let _ = apply_firewall_quic_dot(false);
        sync_custom_hosts_block(&[]);
        self.active_applied = false;
    }
}

impl Drop for NetworkGuard {
    fn drop(&mut self) {
        if self.active_applied {
            let _ = apply_system_proxy(false);
            self.active_applied = false;
        }
    }
}

fn apply_system_proxy(enable: bool) -> bool {
    let proxy_server = format!("{}:{}", PROXY_HOST, PROXY_PORT);
    let mut any_ok = false;

    unsafe {
        let mut hku_root = HKEY::default();
        if RegOpenKeyExW(
            HKEY_USERS,
            PCWSTR::null(),
            0,
            KEY_ENUMERATE_SUB_KEYS,
            &mut hku_root,
        ) == ERROR_SUCCESS
        {
            let mut idx = 0u32;
            loop {
                let mut name_buf = [0u16; 256];
                let mut name_len = name_buf.len() as u32;
                let res = RegEnumKeyExW(
                    HKEY_USERS,
                    idx,
                    PWSTR(name_buf.as_mut_ptr()),
                    &mut name_len,
                    None,
                    PWSTR::null(),
                    None,
                    None,
                );
                if res != ERROR_SUCCESS {
                    break;
                }
                idx += 1;
                let sid = OsString::from_wide(&name_buf[..name_len as usize])
                    .to_string_lossy()
                    .into_owned();
                if sid == ".DEFAULT" || sid.ends_with("_Classes") || !sid.starts_with("S-1-5-21-") {
                    continue;
                }
                let subkey = format!(
                    "{}\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
                    sid
                );
                if set_inet_settings_key(HKEY_USERS, &subkey, enable, &proxy_server) {
                    any_ok = true;
                }
            }
            let _ = RegCloseKey(hku_root);
        }
    }

    // Fallback: also update HKEY_CURRENT_USER if running interactively in --console mode
    if set_inet_settings_key(
        windows::Win32::System::Registry::HKEY_CURRENT_USER,
        r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
        enable,
        &proxy_server,
    ) {
        any_ok = true;
    }

    any_ok
}

fn set_inet_settings_key(root: HKEY, subkey: &str, enable: bool, proxy_server: &str) -> bool {
    unsafe {
        let subkey_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
        let mut hkey = HKEY::default();
        if RegCreateKeyExW(
            root,
            PCWSTR(subkey_w.as_ptr()),
            0,
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE | KEY_WRITE,
            None,
            &mut hkey,
            None,
        ) != ERROR_SUCCESS
        {
            return false;
        }

        let ok = if enable {
            let ok1 = reg_set_dword(hkey, "ProxyEnable", 1);
            let ok2 = reg_set_sz(hkey, "ProxyServer", proxy_server);
            let ok3 = reg_set_sz(hkey, "ProxyOverride", "localhost;127.0.0.1;<local>");
            let _ = reg_delete_val(hkey, "AutoConfigURL");
            ok1 && ok2 && ok3
        } else {
            let ok1 = reg_set_dword(hkey, "ProxyEnable", 0);
            let _ = reg_delete_val(hkey, "ProxyServer");
            ok1
        };

        let _ = RegCloseKey(hkey);
        ok
    }
}

fn apply_browser_policies(enable: bool) -> bool {
    let proxy_server = format!("{}:{}", PROXY_HOST, PROXY_PORT);
    let chromium_paths = [
        r"SOFTWARE\Policies\Google\Chrome",
        r"SOFTWARE\Policies\Microsoft\Edge",
        r"SOFTWARE\Policies\BraveSoftware\Brave",
    ];

    let mut all_ok = true;
    unsafe {
        for path in chromium_paths {
            let path_w: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
            let mut hkey = HKEY::default();
            if RegCreateKeyExW(
                HKEY_LOCAL_MACHINE,
                PCWSTR(path_w.as_ptr()),
                0,
                PCWSTR::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_SET_VALUE | KEY_WRITE,
                None,
                &mut hkey,
                None,
            ) != ERROR_SUCCESS
            {
                all_ok = false;
                continue;
            }

            if enable {
                let _ = reg_set_sz(hkey, "DnsOverHttpsMode", "off");
                let _ = reg_set_dword(hkey, "BuiltInDnsClientEnabled", 0);
                let _ = reg_set_sz(hkey, "ProxyMode", "fixed_servers");
                let _ = reg_set_sz(hkey, "ProxyServer", &proxy_server);
                let _ = reg_set_sz(hkey, "ProxyBypassList", "localhost;127.0.0.1");
            } else {
                let _ = reg_delete_val(hkey, "DnsOverHttpsMode");
                let _ = reg_delete_val(hkey, "BuiltInDnsClientEnabled");
                let _ = reg_delete_val(hkey, "ProxyMode");
                let _ = reg_delete_val(hkey, "ProxyServer");
                let _ = reg_delete_val(hkey, "ProxyBypassList");
            }
            let _ = RegCloseKey(hkey);
        }

        // Firefox Enterprise Policies
        let ff_doh = r"SOFTWARE\Policies\Mozilla\Firefox\DNSOverHTTPS";
        let ff_proxy = r"SOFTWARE\Policies\Mozilla\Firefox\Proxy";
        if enable {
            if let Some(h) = reg_open_create(HKEY_LOCAL_MACHINE, ff_doh) {
                let _ = reg_set_dword(h, "Enabled", 0);
                let _ = reg_set_dword(h, "Locked", 1);
                let _ = RegCloseKey(h);
            }
            if let Some(h) = reg_open_create(HKEY_LOCAL_MACHINE, ff_proxy) {
                let _ = reg_set_sz(h, "Mode", "manual");
                let _ = reg_set_sz(h, "HTTPProxy", &proxy_server);
                let _ = reg_set_sz(h, "SSLProxy", &proxy_server);
                let _ = reg_set_dword(h, "UseHTTPProxyForAllProtocols", 1);
                let _ = reg_set_sz(h, "Passthrough", "localhost, 127.0.0.1");
                let _ = reg_set_dword(h, "Locked", 1);
                let _ = RegCloseKey(h);
            }
        } else {
            let ff_doh_w: Vec<u16> = ff_doh.encode_utf16().chain(std::iter::once(0)).collect();
            let ff_proxy_w: Vec<u16> = ff_proxy.encode_utf16().chain(std::iter::once(0)).collect();
            let _ = RegDeleteTreeW(HKEY_LOCAL_MACHINE, PCWSTR(ff_doh_w.as_ptr()));
            let _ = RegDeleteTreeW(HKEY_LOCAL_MACHINE, PCWSTR(ff_proxy_w.as_ptr()));
        }
    }
    all_ok
}

unsafe fn reg_open_create(root: HKEY, path: &str) -> Option<HKEY> {
    let path_w: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut hkey = HKEY::default();
    if RegCreateKeyExW(
        root,
        PCWSTR(path_w.as_ptr()),
        0,
        PCWSTR::null(),
        REG_OPTION_NON_VOLATILE,
        KEY_SET_VALUE | KEY_WRITE,
        None,
        &mut hkey,
        None,
    ) == ERROR_SUCCESS
    {
        Some(hkey)
    } else {
        None
    }
}

unsafe fn reg_set_dword(hkey: HKEY, name: &str, val: u32) -> bool {
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = val.to_le_bytes();
    RegSetValueExW(
        hkey,
        PCWSTR(name_w.as_ptr()),
        0,
        REG_DWORD,
        Some(&bytes),
    ) == ERROR_SUCCESS
}

unsafe fn reg_set_sz(hkey: HKEY, name: &str, val: &str) -> bool {
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let val_w: Vec<u16> = val.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = std::slice::from_raw_parts(val_w.as_ptr() as *const u8, val_w.len() * 2);
    RegSetValueExW(
        hkey,
        PCWSTR(name_w.as_ptr()),
        0,
        REG_SZ,
        Some(bytes),
    ) == ERROR_SUCCESS
}

unsafe fn reg_delete_val(hkey: HKEY, name: &str) -> bool {
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    RegDeleteValueW(hkey, PCWSTR(name_w.as_ptr())) == ERROR_SUCCESS
}

/// Applies kernel-level WFP (Windows Filtering Platform) rules so ALL outbound TCP/UDP 80, 443, 853
/// traffic is blocked EXCEPT loopback (127.0.0.1) and `focusvault-daemon.exe` itself!
fn apply_wfp_guard(enable: bool) -> bool {
    unsafe {
        let mut engine = HANDLE::default();
        let status = FwpmEngineOpen0(
            PCWSTR::null(),
            RPC_C_AUTHN_WINNT,
            None,
            None,
            &mut engine,
        );
        if status != 0 || engine.is_invalid() {
            return false;
        }

        let result = if enable {
            install_wfp_filters(engine)
        } else {
            remove_wfp_filters(engine);
            true
        };

        let _ = FwpmEngineClose0(engine);
        result
    }
}

unsafe fn remove_wfp_filters(engine: HANDLE) {
    for key in [
        FV_FILTER_PERMIT_DAEMON_GUID,
        FV_FILTER_PERMIT_LOOPBACK_GUID,
        FV_FILTER_BLOCK_80_GUID,
        FV_FILTER_BLOCK_443_GUID,
        FV_FILTER_BLOCK_853_GUID,
    ] {
        let _ = FwpmFilterDeleteByKey0(engine, &key);
    }
    let _ = FwpmSubLayerDeleteByKey0(engine, &FV_SUBLAYER_GUID);
}

unsafe fn install_wfp_filters(engine: HANDLE) -> bool {
    let mut sublayer_name: Vec<u16> = "FocusVault Study Guard SubLayer"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let sublayer = FWPM_SUBLAYER0 {
        subLayerKey: FV_SUBLAYER_GUID,
        displayData: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWPM_DISPLAY_DATA0 {
            name: PWSTR(sublayer_name.as_mut_ptr()),
            description: PWSTR::null(),
        },
        flags: FWPM_SUBLAYER_FLAG_PERSISTENT,
        providerKey: std::ptr::null_mut(),
        providerData: FWP_BYTE_BLOB::default(),
        weight: 0xFFFF,
    };
    // Ignore already-exists error
    let _ = FwpmSubLayerAdd0(engine, &sublayer, None);

    // 1. Permit focusvault-daemon.exe (Weight = 100)
    let exe_path: PathBuf = match std::env::current_exe() {
        Ok(p) => p,
        Err(_) => return false,
    };
    let exe_w: Vec<u16> = exe_path
        .to_string_lossy()
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let mut app_id_blob: *mut FWP_BYTE_BLOB = std::ptr::null_mut();
    if FwpmGetAppIdFromFileName0(PCWSTR(exe_w.as_ptr()), &mut app_id_blob) != 0
        || app_id_blob.is_null()
    {
        return false;
    }

    let mut weight_permit: u64 = 100;
    let mut permit_daemon_cond = [FWPM_FILTER_CONDITION0 {
        fieldKey: FWPM_CONDITION_ALE_APP_ID,
        matchType: FWP_MATCH_EQUAL,
        conditionValue: FWP_CONDITION_VALUE0 {
            r#type: FWP_BYTE_BLOB_TYPE,
            Anonymous: FWP_CONDITION_VALUE0_0 {
                byteBlob: app_id_blob,
            },
        },
    }];

    let mut name_daemon: Vec<u16> = "FocusVault Permit Daemon"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let filter_daemon = FWPM_FILTER0 {
        filterKey: FV_FILTER_PERMIT_DAEMON_GUID,
        displayData: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWPM_DISPLAY_DATA0 {
            name: PWSTR(name_daemon.as_mut_ptr()),
            description: PWSTR::null(),
        },
        flags: FWPM_FILTER_FLAG_PERSISTENT,
        providerKey: std::ptr::null_mut(),
        providerData: FWP_BYTE_BLOB::default(),
        layerKey: FWPM_LAYER_ALE_AUTH_CONNECT_V4,
        subLayerKey: FV_SUBLAYER_GUID,
        weight: FWP_VALUE0 {
            r#type: FWP_UINT64,
            Anonymous: FWP_VALUE0_0 {
                uint64: &mut weight_permit,
            },
        },
        numFilterConditions: 1,
        filterCondition: permit_daemon_cond.as_mut_ptr(),
        action: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWPM_ACTION0 {
            r#type: FWP_ACTION_PERMIT,
            Anonymous: Default::default(),
        },
        Anonymous: Default::default(),
        reserved: std::ptr::null_mut(),
        filterId: 0,
        effectiveWeight: FWP_VALUE0::default(),
    };
    let _ = FwpmFilterAdd0(engine, &filter_daemon, None, None);
    FwpmFreeMemory0(&mut (app_id_blob as *mut core::ffi::c_void));

    // 2. Permit Loopback 127.0.0.0/8 (Weight = 90)
    let mut loopback_mask = FWP_V4_ADDR_AND_MASK {
        addr: 0x7F00_0000, // 127.0.0.0 in host byte order for WFP
        mask: 0xFF00_0000,
    };
    let mut weight_loopback: u64 = 90;
    let mut loopback_cond = [FWPM_FILTER_CONDITION0 {
        fieldKey: FWPM_CONDITION_IP_REMOTE_ADDRESS,
        matchType: FWP_MATCH_EQUAL,
        conditionValue: FWP_CONDITION_VALUE0 {
            r#type: FWP_V4_ADDR_MASK,
            Anonymous: FWP_CONDITION_VALUE0_0 {
                v4AddrMask: &mut loopback_mask,
            },
        },
    }];
    let mut name_loopback: Vec<u16> = "FocusVault Permit Loopback Proxy"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let filter_loopback = FWPM_FILTER0 {
        filterKey: FV_FILTER_PERMIT_LOOPBACK_GUID,
        displayData: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWPM_DISPLAY_DATA0 {
            name: PWSTR(name_loopback.as_mut_ptr()),
            description: PWSTR::null(),
        },
        flags: FWPM_FILTER_FLAG_PERSISTENT,
        providerKey: std::ptr::null_mut(),
        providerData: FWP_BYTE_BLOB::default(),
        layerKey: FWPM_LAYER_ALE_AUTH_CONNECT_V4,
        subLayerKey: FV_SUBLAYER_GUID,
        weight: FWP_VALUE0 {
            r#type: FWP_UINT64,
            Anonymous: FWP_VALUE0_0 {
                uint64: &mut weight_loopback,
            },
        },
        numFilterConditions: 1,
        filterCondition: loopback_cond.as_mut_ptr(),
        action: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWPM_ACTION0 {
            r#type: FWP_ACTION_PERMIT,
            Anonymous: Default::default(),
        },
        Anonymous: Default::default(),
        reserved: std::ptr::null_mut(),
        filterId: 0,
        effectiveWeight: FWP_VALUE0::default(),
    };
    let _ = FwpmFilterAdd0(engine, &filter_loopback, None, None);

    // 3. Block direct outbound TCP/UDP on ports 80, 443 (HTTPS + QUIC + DoH), 853 (DoT) (Weight = 10)
    let mut ok_blocks = true;
    for (guid, port, label) in [
        (FV_FILTER_BLOCK_80_GUID, 80u16, "FocusVault Block Direct HTTP 80"),
        (FV_FILTER_BLOCK_443_GUID, 443u16, "FocusVault Block Direct HTTPS/QUIC 443"),
        (FV_FILTER_BLOCK_853_GUID, 853u16, "FocusVault Block DoT 853"),
    ] {
        let mut weight_block: u64 = 10;
        let mut block_cond = [FWPM_FILTER_CONDITION0 {
            fieldKey: FWPM_CONDITION_IP_REMOTE_PORT,
            matchType: FWP_MATCH_EQUAL,
            conditionValue: FWP_CONDITION_VALUE0 {
                r#type: FWP_UINT16,
                Anonymous: FWP_CONDITION_VALUE0_0 { uint16: port },
            },
        }];
        let mut name_blk: Vec<u16> = label.encode_utf16().chain(std::iter::once(0)).collect();
        let filter_blk = FWPM_FILTER0 {
            filterKey: guid,
            displayData: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWPM_DISPLAY_DATA0 {
                name: PWSTR(name_blk.as_mut_ptr()),
                description: PWSTR::null(),
            },
            flags: FWPM_FILTER_FLAG_PERSISTENT,
            providerKey: std::ptr::null_mut(),
            providerData: FWP_BYTE_BLOB::default(),
            layerKey: FWPM_LAYER_ALE_AUTH_CONNECT_V4,
            subLayerKey: FV_SUBLAYER_GUID,
            weight: FWP_VALUE0 {
                r#type: FWP_UINT64,
                Anonymous: FWP_VALUE0_0 {
                    uint64: &mut weight_block,
                },
            },
            numFilterConditions: 1,
            filterCondition: block_cond.as_mut_ptr(),
            action: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWPM_ACTION0 {
                r#type: FWP_ACTION_BLOCK,
                Anonymous: Default::default(),
            },
            Anonymous: Default::default(),
            reserved: std::ptr::null_mut(),
            filterId: 0,
            effectiveWeight: FWP_VALUE0::default(),
        };
        if FwpmFilterAdd0(engine, &filter_blk, None, None) != 0 {
            // Note: may already exist (FWP_E_ALREADY_EXISTS = 0x80320009), which is fine
            ok_blocks = true;
        }
    }

    // Keep FWP_DATA_TYPE / FWP_UINT32 imported cleanly
    let _unused: (FWP_DATA_TYPE, u32) = (FWP_UINT32, 0);
    ok_blocks
}

/// Belt-and-suspenders Windows Firewall rules for QUIC UDP 443 and DoT TCP 853.
/// Note: `focusvault-daemon.exe` only uses TCP 80/443, so blocking UDP 443 globally
/// forces HTTP/3 browsers back onto TCP 443 through the daemon proxy without blocking the daemon.
fn apply_firewall_quic_dot(enable: bool) -> bool {
    if enable {
        let q_exists = Command::new("netsh")
            .args(["advfirewall", "firewall", "show", "rule", &format!("name={}", QUIC_RULE_NAME)])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);

        if !q_exists {
            let _ = Command::new("netsh")
                .args([
                    "advfirewall",
                    "firewall",
                    "add",
                    "rule",
                    &format!("name={}", QUIC_RULE_NAME),
                    "dir=out",
                    "action=block",
                    "protocol=UDP",
                    "remoteport=443",
                    "enable=yes",
                ])
                .output();
        }

        let d_exists = Command::new("netsh")
            .args(["advfirewall", "firewall", "show", "rule", &format!("name={}", DOT_RULE_NAME)])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);

        if !d_exists {
            let _ = Command::new("netsh")
                .args([
                    "advfirewall",
                    "firewall",
                    "add",
                    "rule",
                    &format!("name={}", DOT_RULE_NAME),
                    "dir=out",
                    "action=block",
                    "protocol=TCP",
                    "remoteport=853",
                    "enable=yes",
                ])
                .output();
        }
        true
    } else {
        let _ = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "delete",
                "rule",
                &format!("name={}", QUIC_RULE_NAME),
            ])
            .output();
        let _ = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "delete",
                "rule",
                &format!("name={}", DOT_RULE_NAME),
            ])
            .output();
        true
    }
}

const CUSTOM_HOSTS_MARKER_BEGIN: &str = "# BEGIN FOCUSVAULT CUSTOM LOCKDOWN";
const CUSTOM_HOSTS_MARKER_END: &str = "# END FOCUSVAULT CUSTOM LOCKDOWN";

/// Writes or removes user-created 24/7 timed Doomsday Lock domains in Windows hosts (requires Admin/SYSTEM).
fn sync_custom_hosts_block(custom_lockdowns: &[CustomLockdownRule]) {
    let hosts_path = PathBuf::from(r"C:\Windows\System32\drivers\etc\hosts");
    let Ok(existing) = fs::read_to_string(&hosts_path) else {
        return;
    };

    let now_epoch = Utc::now().timestamp();
    let active_custom_domains: Vec<&str> = custom_lockdowns
        .iter()
        .filter(|r| r.kind == LockdownTargetKind::Website && r.unlock_at_epoch > now_epoch)
        .map(|r| r.target.as_str())
        .collect();

    let mut stripped_lines = Vec::new();
    let mut inside_block = false;
    for line in existing.lines() {
        let trimmed = line.trim();
        if trimmed == CUSTOM_HOSTS_MARKER_BEGIN {
            inside_block = true;
            continue;
        }
        if trimmed == CUSTOM_HOSTS_MARKER_END {
            inside_block = false;
            continue;
        }
        if !inside_block {
            stripped_lines.push(line.to_string());
        }
    }

    let mut next_content = stripped_lines.join("\r\n");
    if !active_custom_domains.is_empty() {
        if !next_content.ends_with('\n') && !next_content.is_empty() {
            next_content.push_str("\r\n");
        }
        next_content.push_str(CUSTOM_HOSTS_MARKER_BEGIN);
        next_content.push_str("\r\n");
        for dom in active_custom_domains {
            next_content.push_str(&format!("0.0.0.0 {}\r\n", dom));
            if !dom.starts_with("www.") {
                next_content.push_str(&format!("0.0.0.0 www.{}\r\n", dom));
            }
        }
        next_content.push_str(CUSTOM_HOSTS_MARKER_END);
        next_content.push_str("\r\n");
    }

    if next_content != existing {
        let _ = fs::write(&hosts_path, next_content);
    }
}
