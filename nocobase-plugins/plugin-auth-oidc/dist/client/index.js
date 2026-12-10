/* @soundworkbench/plugin-auth-oidc v2.2.57 - UMD + Named AMD client bundle */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define("@soundworkbench/plugin-auth-oidc", ["@nocobase/client","react","antd"], factory);
  } else if (typeof module === 'object' && typeof module.exports === 'object') {
    module.exports = factory(require("@nocobase/client"), require("react"), require("antd"));
  } else {
    root["@soundworkbench/plugin-auth-oidc"] = factory(root["@nocobase/client"], root.React, root.antd);
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function (__ext_0, __ext_1, __ext_2) {
  var __externals = {
    "@nocobase/client": __ext_0,
    "react": __ext_1,
    "antd": __ext_2
  };
  var require = function (id) {
    if (Object.prototype.hasOwnProperty.call(__externals, id)) {
      return __externals[id];
    }
    throw new Error('Cannot find external module "' + id + '" in @soundworkbench/plugin-auth-oidc');
  };
  var exports = {};
  var module = { exports: exports };
  (function (exports, require, module) {
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.ts
var index_exports = {};
__export(index_exports, {
  PluginAuthOidcClient: () => PluginAuthOidcClient,
  completeOidcExchangeOnce: () => completeOidcExchangeOnce,
  default: () => index_default,
  hasOidcCompleteSignal: () => hasOidcCompleteSignal,
  resetClientExchangeState: () => resetClientExchangeState,
  soundworkbenchOidcAdminSettingsForm: () => soundworkbenchOidcAdminSettingsForm,
  soundworkbenchOidcSignInButton: () => soundworkbenchOidcSignInButton
});
module.exports = __toCommonJS(index_exports);
var import_client3 = require("@nocobase/client");

// src/client/AdminSettingsForm.tsx
var import_react = __toESM(require("react"));
var import_antd = require("antd");
var import_client = require("@nocobase/client");

// src/client/exchange.ts
var CLIENT_AUTH_TYPE = "swb-oidc";
var CLIENT_LOGIN_PATH = "/api/swbOidc:login";
var CLIENT_EXCHANGE_RESOURCE = "swbOidc:exchange";
var CLIENT_EXCHANGE_HTTP_PATH = "/api/swbOidc:exchange";
var CLIENT_STATUS_RESOURCE = "swbOidc:status";
var CLIENT_DEFAULT_RETURN_TO = "/rd-workbench";
var inFlightExchange = null;
var completedForSearch = null;
function resetClientExchangeState() {
  inFlightExchange = null;
  completedForSearch = null;
}
function sanitizeClientPath(path, fallback = CLIENT_DEFAULT_RETURN_TO) {
  if (!path) return fallback;
  const trimmed = path.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\") || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}
function hasOidcCompleteSignal(search) {
  if (!search) return false;
  const params = new URLSearchParams(search);
  if (params.get("oidc_complete") === "1") {
    return true;
  }
  const redirectParam = params.get("redirect");
  if (redirectParam) {
    try {
      const parsed = new URL(redirectParam, "https://placeholder.local");
      if (parsed.searchParams.get("oidc_complete") === "1") {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}
function stripOidcQueryParams(pathWithSearch) {
  try {
    const url = new URL(pathWithSearch, "https://placeholder.local");
    url.searchParams.delete("oidc_complete");
    url.searchParams.delete("oidc_error");
    const qs = url.searchParams.toString();
    return `${url.pathname}${qs ? `?${qs}` : ""}${url.hash || ""}`;
  } catch {
    return CLIENT_DEFAULT_RETURN_TO;
  }
}
function computeCleanRedirectTarget(pathname, search, fallback = CLIENT_DEFAULT_RETURN_TO) {
  const params = new URLSearchParams(search);
  const isSignInPage = pathname === "/signin" || pathname === "/login" || pathname === "/";
  if (isSignInPage) {
    const redirectParam = params.get("redirect");
    if (redirectParam) {
      const safe = sanitizeClientPath(redirectParam, fallback);
      const cleaned = stripOidcQueryParams(safe);
      if (cleaned !== "/signin" && cleaned !== "/login") {
        return cleaned;
      }
    }
    return fallback;
  }
  return stripOidcQueryParams(`${pathname}${search}`);
}
function buildLoginRedirectUrl(currentSearch) {
  const params = new URLSearchParams(currentSearch || "");
  const requested = params.get("redirect");
  const safeTarget = sanitizeClientPath(
    requested ? stripOidcQueryParams(requested) : void 0,
    CLIENT_DEFAULT_RETURN_TO
  );
  return `${CLIENT_LOGIN_PATH}?returnTo=${encodeURIComponent(safeTarget)}`;
}
async function performExchangeRequest(apiClient) {
  if (apiClient && typeof apiClient.request === "function") {
    const res = await apiClient.request({
      url: CLIENT_EXCHANGE_RESOURCE,
      method: "post",
      withCredentials: true,
      skipAuth: true
    });
    const raw2 = res?.data ?? {};
    const payload2 = raw2 && typeof raw2.data === "object" && raw2.data !== null ? raw2.data : raw2;
    return {
      token: typeof payload2.token === "string" ? payload2.token : void 0,
      user: payload2.user,
      authenticator: typeof payload2.authenticator === "string" ? payload2.authenticator : void 0
    };
  }
  if (typeof fetch !== "function") {
    throw new Error("NO_HTTP_CLIENT");
  }
  const response = await fetch(CLIENT_EXCHANGE_HTTP_PATH, {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json" }
  });
  if (!response.ok) {
    throw new Error(`EXCHANGE_HTTP_${response.status}`);
  }
  const raw = await response.json();
  const payload = raw && typeof raw.data === "object" && raw.data !== null ? raw.data : raw;
  return {
    token: typeof payload.token === "string" ? payload.token : void 0,
    user: payload.user,
    authenticator: typeof payload.authenticator === "string" ? payload.authenticator : void 0
  };
}
function completeOidcExchangeOnce(apiClient) {
  if (typeof window === "undefined" || !window.location) {
    return Promise.resolve({ ok: false, errorMessage: "NOT_BROWSER" });
  }
  const currentSearch = window.location.search || "";
  if (!hasOidcCompleteSignal(currentSearch)) {
    return Promise.resolve({ ok: false });
  }
  if (completedForSearch === currentSearch && inFlightExchange) {
    return inFlightExchange;
  }
  completedForSearch = currentSearch;
  inFlightExchange = (async () => {
    const targetPath = computeCleanRedirectTarget(
      window.location.pathname || "/",
      currentSearch,
      CLIENT_DEFAULT_RETURN_TO
    );
    try {
      const payload = await performExchangeRequest(apiClient);
      if (!payload.token) {
        return {
          ok: false,
          errorMessage: "\u767B\u5F55\u7968\u636E\u6362\u53D6\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u70B9\u51FB\u98DE\u4E66\u7EDF\u4E00\u767B\u5F55\u3002"
        };
      }
      if (apiClient?.auth) {
        apiClient.auth.setToken(payload.token);
        if (typeof apiClient.auth.setAuthenticator === "function") {
          apiClient.auth.setAuthenticator(payload.authenticator || CLIENT_AUTH_TYPE);
        }
      }
      const currentFullPath = `${window.location.pathname}${window.location.search}`;
      if (targetPath !== currentFullPath) {
        if (window.location.pathname === "/signin" || window.location.pathname === "/login") {
          window.location.replace(targetPath);
        } else if (typeof window.history?.replaceState === "function") {
          window.history.replaceState(null, "", targetPath);
        }
      }
      return {
        ok: true,
        targetPath,
        token: payload.token,
        user: payload.user
      };
    } catch {
      return {
        ok: false,
        errorMessage: "\u767B\u5F55\u7968\u636E\u5DF2\u5931\u6548\u6216\u5DF2\u4F7F\u7528\uFF0C\u8BF7\u91CD\u65B0\u53D1\u8D77\u98DE\u4E66\u7EDF\u4E00\u767B\u5F55\u3002"
      };
    }
  })();
  return inFlightExchange;
}

// src/client/AdminSettingsForm.tsx
var soundworkbenchOidcAdminSettingsForm = () => {
  const api = (0, import_client.useAPIClient)();
  const [status, setStatus] = (0, import_react.useState)(null);
  const [loadFailed, setLoadFailed] = (0, import_react.useState)(false);
  (0, import_react.useEffect)(() => {
    let active = true;
    api.request({
      url: CLIENT_STATUS_RESOURCE,
      method: "get"
    }).then((res) => {
      if (!active) return;
      const raw = res?.data ?? {};
      const payload = raw && typeof raw.data === "object" && raw.data !== null ? raw.data : raw;
      setStatus(payload);
    }).catch(() => {
      if (!active) return;
      setLoadFailed(true);
    });
    return () => {
      active = false;
    };
  }, [api]);
  return /* @__PURE__ */ import_react.default.createElement(import_antd.Space, { direction: "vertical", size: "middle", style: { width: "100%" } }, /* @__PURE__ */ import_react.default.createElement(
    import_antd.Alert,
    {
      type: status?.configured && status?.allowlistConfigured ? "success" : "warning",
      showIcon: true,
      message: "SoundWorkbench \u7EDF\u4E00\u8BA4\u8BC1\uFF08OIDC\uFF09\u7531\u670D\u52A1\u7AEF\u73AF\u5883\u53D8\u91CF\u9A71\u52A8\uFF08Fail-Closed\uFF09",
      description: "\u5BA2\u6237\u7AEF\u5BC6\u94A5\uFF08NOCOBASE_OIDC_CLIENT_SECRET\uFF09\u4E0E\u51C6\u5165\u767D\u540D\u5355\uFF08NOCOBASE_OIDC_ALLOWLIST\uFF09\u4EC5\u4FDD\u5B58\u5728\u5BB9\u5668\u73AF\u5883\u53D8\u91CF\u4E2D\uFF0C\u4E0D\u5199\u5165\u524D\u7AEF\u53EF\u8BFB\u914D\u7F6E\u8868\u3002\u767D\u540D\u5355\u4E3A\u7A7A\u65F6\u9ED8\u8BA4\u62D2\u7EDD\u5168\u90E8\u767B\u5F55\u3002"
    }
  ), loadFailed ? /* @__PURE__ */ import_react.default.createElement(import_antd.Alert, { type: "error", showIcon: true, message: "\u65E0\u6CD5\u8BFB\u53D6 /api/swbOidc:status \u8FD0\u884C\u72B6\u6001" }) : /* @__PURE__ */ import_react.default.createElement(import_antd.Descriptions, { bordered: true, size: "small", column: 1 }, /* @__PURE__ */ import_react.default.createElement(import_antd.Descriptions.Item, { label: "\u8BA4\u8BC1\u5668\u6807\u8BC6" }, /* @__PURE__ */ import_react.default.createElement(import_antd.Typography.Text, { code: true }, status?.authenticatorName || CLIENT_AUTH_TYPE)), /* @__PURE__ */ import_react.default.createElement(import_antd.Descriptions.Item, { label: "OIDC \u5BC6\u94A5\u72B6\u6001" }, status ? /* @__PURE__ */ import_react.default.createElement(import_antd.Tag, { color: status.configured ? "green" : "red" }, status.configured ? "\u5DF2\u914D\u7F6E" : "\u672A\u914D\u7F6E\uFF08Fail-Closed\uFF09") : /* @__PURE__ */ import_react.default.createElement(import_antd.Tag, null, "\u68C0\u6D4B\u4E2D\u2026")), /* @__PURE__ */ import_react.default.createElement(import_antd.Descriptions.Item, { label: "\u767D\u540D\u5355\u51C6\u5165\u72B6\u6001" }, status ? /* @__PURE__ */ import_react.default.createElement(import_antd.Tag, { color: status.allowlistConfigured ? "green" : "red" }, status.allowlistConfigured ? "\u5DF2\u542F\u7528\u767D\u540D\u5355" : "\u767D\u540D\u5355\u4E3A\u7A7A\uFF08\u5DF2\u9ED8\u8BA4\u62D2\u7EDD\uFF09") : /* @__PURE__ */ import_react.default.createElement(import_antd.Tag, null, "\u68C0\u6D4B\u4E2D\u2026")), /* @__PURE__ */ import_react.default.createElement(import_antd.Descriptions.Item, { label: "\u56DE\u8C03\u5730\u5740 (redirect_uri)" }, /* @__PURE__ */ import_react.default.createElement(import_antd.Typography.Text, { code: true, copyable: true }, status?.callbackUrl || "/api/swbOidc:callback")), /* @__PURE__ */ import_react.default.createElement(import_antd.Descriptions.Item, { label: "\u767B\u5F55\u5165\u53E3" }, /* @__PURE__ */ import_react.default.createElement(import_antd.Typography.Text, { code: true }, status?.loginPath || CLIENT_LOGIN_PATH))));
};

// src/client/SignInButton.tsx
var import_react2 = __toESM(require("react"));
var import_antd2 = require("antd");
var import_client2 = require("@nocobase/client");
var KNOWN_ERROR_MESSAGES = {
  access_denied: "\u60A8\u53D6\u6D88\u4E86\u98DE\u4E66\u7EDF\u4E00\u8BA4\u8BC1\u6388\u6743\uFF0C\u8BF7\u91CD\u8BD5\u3002",
  oidc_error: "\u7EDF\u4E00\u8BA4\u8BC1\u8FD4\u56DE\u5F02\u5E38\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002",
  invalid_request: "\u8BA4\u8BC1\u8BF7\u6C42\u53C2\u6570\u65E0\u6548\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u68C0\u67E5\u914D\u7F6E\u3002",
  server_error: "\u4F01\u4E1A\u7EDF\u4E00\u8BA4\u8BC1\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002"
};
function readUrlErrorCode() {
  if (typeof window === "undefined" || !window.location?.search) return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get("oidc_error");
  if (!code) return null;
  return KNOWN_ERROR_MESSAGES[code] || "\u98DE\u4E66\u7EDF\u4E00\u8BA4\u8BC1\u767B\u5F55\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u8054\u7CFB\u7BA1\u7406\u5458\u3002";
}
var FeishuShieldIcon = () => /* @__PURE__ */ import_react2.default.createElement(
  "svg",
  {
    width: "16",
    height: "16",
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": "true",
    style: { display: "inline-block", verticalAlign: "-2px", marginRight: 8 }
  },
  /* @__PURE__ */ import_react2.default.createElement(
    "path",
    {
      d: "M12 2L4 5.5V11.5C4 16.7 7.4 21.3 12 22.8C16.6 21.3 20 16.7 20 11.5V5.5L12 2Z",
      stroke: "currentColor",
      strokeWidth: "1.8",
      strokeLinejoin: "round"
    }
  ),
  /* @__PURE__ */ import_react2.default.createElement(
    "path",
    {
      d: "M8.5 12.2L10.9 14.6L15.8 9.6",
      stroke: "currentColor",
      strokeWidth: "2",
      strokeLinecap: "round",
      strokeLinejoin: "round"
    }
  )
);
var soundworkbenchOidcSignInButton = ({
  authenticator
}) => {
  const api = (0, import_client2.useAPIClient)();
  const [exchanging, setExchanging] = (0, import_react2.useState)(false);
  const [hovered, setHovered] = (0, import_react2.useState)(false);
  const [errorMsg, setErrorMsg] = (0, import_react2.useState)(() => readUrlErrorCode());
  (0, import_react2.useEffect)(() => {
    if (typeof window === "undefined" || !window.location) return;
    if (!hasOidcCompleteSignal(window.location.search)) return;
    let cancelled = false;
    setExchanging(true);
    completeOidcExchangeOnce(api).then((result) => {
      if (cancelled) return;
      setExchanging(false);
      if (!result.ok && result.errorMessage) {
        setErrorMsg(result.errorMessage);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [api]);
  const publicOpts = authenticator?.options?.public;
  const label = typeof publicOpts?.buttonTitle === "string" && publicOpts.buttonTitle.trim() || authenticator?.title || "\u7EDF\u4E00\u767B\u5F55\uFF08OIDC \u8BA4\u8BC1\uFF09";
  const handleClick = () => {
    if (typeof window === "undefined" || !window.location) return;
    const target = buildLoginRedirectUrl(window.location.search);
    window.location.assign(target);
  };
  return /* @__PURE__ */ import_react2.default.createElement("div", { style: { width: "100%" } }, errorMsg ? /* @__PURE__ */ import_react2.default.createElement(
    import_antd2.Alert,
    {
      type: "error",
      showIcon: true,
      message: errorMsg,
      style: { marginBottom: 12, textAlign: "left" }
    }
  ) : null, /* @__PURE__ */ import_react2.default.createElement(
    import_antd2.Button,
    {
      block: true,
      size: "large",
      loading: exchanging,
      onClick: handleClick,
      onMouseEnter: () => setHovered(true),
      onMouseLeave: () => setHovered(false),
      style: {
        backgroundColor: hovered ? "#24007a" : "#170057",
        borderColor: hovered ? "#24007a" : "#170057",
        color: "#ffffff",
        fontWeight: 600,
        height: 44,
        borderRadius: 8,
        boxShadow: "0 4px 12px rgba(23, 0, 87, 0.22)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transition: "background-color 180ms ease, border-color 180ms ease"
      }
    },
    /* @__PURE__ */ import_react2.default.createElement(FeishuShieldIcon, null),
    /* @__PURE__ */ import_react2.default.createElement("span", null, exchanging ? "\u6B63\u5728\u5B8C\u6210\u98DE\u4E66\u8BA4\u8BC1\u767B\u5F55\u2026" : label)
  ));
};

// src/client/index.ts
var PluginAuthOidcClient = class extends import_client3.Plugin {
  async load() {
    if (typeof window !== "undefined" && window.location && hasOidcCompleteSignal(window.location.search)) {
      await completeOidcExchangeOnce(this.app.apiClient);
    }
    const auth = this.app.pm?.get("auth");
    if (auth && typeof auth.registerType === "function") {
      auth.registerType(CLIENT_AUTH_TYPE, {
        label: "\u7EDF\u4E00\u767B\u5F55\uFF08OIDC \u8BA4\u8BC1\uFF09",
        title: "\u7EDF\u4E00\u767B\u5F55\uFF08OIDC \u8BA4\u8BC1\uFF09",
        getAuthType: () => CLIENT_AUTH_TYPE,
        components: {
          SignInButton: soundworkbenchOidcSignInButton,
          AdminSettingsForm: soundworkbenchOidcAdminSettingsForm
        }
      });
    }
    if (typeof this.app.addComponents === "function") {
      this.app.addComponents({
        soundworkbenchOidcSignInButton,
        soundworkbenchOidcAdminSettingsForm
      });
    }
  }
};
var index_default = PluginAuthOidcClient;

  })(exports, require, module);
  return module.exports;
});
