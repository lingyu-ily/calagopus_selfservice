import { faServer } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Extension, type ExtensionContext } from 'shared';
import ConfigurationPage from './ConfigurationPage.tsx';
import CreateServerPage from './CreateServerPage.tsx';
import DeleteServerContainer from './DeleteServerContainer.tsx';
import translations from './translations.ts';

class SelfServiceExtension extends Extension {
  public cardConfigurationPage: React.FC | null = ConfigurationPage;
  public cardComponent: React.FC | null = null;
  public cardIcon: React.ReactNode = <FontAwesomeIcon icon={faServer} />;

  public initialize(ctx: ExtensionContext): void {
    ctx.extensionRegistry.routes.addAccountRoute({
      name: () => translations.getTranslations().t('navigation', {}),
      icon: faServer,
      path: '/create-server',
      element: CreateServerPage,
    });
    ctx.extensionRegistry.pages.server.settings.settingContainers.appendComponent(DeleteServerContainer);
    ctx.extensionRegistry.permissionIcons.addUserPermissionIcon('self-service', <FontAwesomeIcon icon={faServer} />);
  }
}

export default new SelfServiceExtension();
