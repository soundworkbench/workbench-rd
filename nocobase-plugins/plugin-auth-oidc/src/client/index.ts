import { Plugin } from '@nocobase/client';
import { soundworkbenchOidcAdminSettingsForm } from './AdminSettingsForm';
import {
  CLIENT_AUTH_TYPE,
  completeOidcExchangeOnce,
  hasOidcCompleteSignal,
  resetClientExchangeState,
} from './exchange';
import { soundworkbenchOidcSignInButton } from './SignInButton';

export class PluginAuthOidcClient extends Plugin {
  async load(): Promise<void> {
    // Exchange one-time HttpOnly ticket before route guards run when returning from OIDC callback
    if (
      typeof window !== 'undefined' &&
      window.location &&
      hasOidcCompleteSignal(window.location.search)
    ) {
      await completeOidcExchangeOnce(this.app.apiClient);
    }

    const auth = this.app.pm?.get('auth');
    if (auth && typeof auth.registerType === 'function') {
      auth.registerType(CLIENT_AUTH_TYPE, {
        label: '统一登录（OIDC 认证）',
        title: '统一登录（OIDC 认证）',
        getAuthType: () => CLIENT_AUTH_TYPE,
        components: {
          SignInButton: soundworkbenchOidcSignInButton,
          AdminSettingsForm: soundworkbenchOidcAdminSettingsForm,
        },
      });
    }

    if (typeof this.app.addComponents === 'function') {
      this.app.addComponents({
        soundworkbenchOidcSignInButton,
        soundworkbenchOidcAdminSettingsForm,
      });
    }
  }
}

export {
  soundworkbenchOidcSignInButton,
  soundworkbenchOidcAdminSettingsForm,
  completeOidcExchangeOnce,
  hasOidcCompleteSignal,
  resetClientExchangeState,
};

export default PluginAuthOidcClient;
