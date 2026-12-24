import {
  IScrollablePaneStyles,
  ISeparatorStyles,
  ScrollablePane,
  ScrollbarVisibility,
  Separator,
} from '@fluentui/react';
import ChangePageLayout from './ChangePageLayout';
import UpdateTranslations from './UpdateTranslations/UpdateTranslations';
import SitesSelectedPermissions from './SitesSelectedPermissions';
import AddAppCatalog from './AddAppCatalog/AddAppCatalog';

export interface IQuickLinkListProps {
  ctx: any;
  plo: any;
  tabId: number;
}

export interface IActionsProps extends IQuickLinkListProps {
  /** Host of the SharePoint admin site in the active tab, '' on other pages */
  adminHost: string;
}

const separatorStyles: ISeparatorStyles = {
  root: {
    fontWeight: 'bold',
  },
  content: undefined,
};

const scrollablePaneStyles: IScrollablePaneStyles = {
  root: {
    marginTop: 50,
  },
  stickyAbove: undefined,
  stickyBelow: undefined,
  stickyBelowItems: undefined,
  contentContainer: undefined,
};
const Actions = ({ ctx, plo, tabId, adminHost }: IActionsProps) => {
  const hasPage = ctx && plo;
  const showTenantActions = adminHost || ctx?.isSPO;
  return hasPage || showTenantActions ? (
    <ScrollablePane scrollbarVisibility={ScrollbarVisibility.auto} styles={scrollablePaneStyles}>
      {hasPage && (
        <>
          <Separator alignContent="start" styles={separatorStyles}>
            Page actions
          </Separator>
          <ChangePageLayout ctx={ctx} plo={plo} tabId={tabId} />
          <UpdateTranslations ctx={ctx} plo={plo} tabId={tabId} />
          <SitesSelectedPermissions ctx={ctx} plo={plo} tabId={tabId} />
        </>
      )}
      {showTenantActions && (
        <>
          <Separator alignContent="start" styles={separatorStyles}>
            Tenant actions
          </Separator>
          <AddAppCatalog key={adminHost} tabId={tabId} adminHost={adminHost} />
        </>
      )}
    </ScrollablePane>
  ) : (
    <></>
  );
};

export default Actions;
