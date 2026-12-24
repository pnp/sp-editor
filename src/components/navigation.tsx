import { FontIcon, Nav, ScrollablePane, Stack, Toggle, TooltipDelay, TooltipHost, Text, INavLink, INavLinkGroup } from '@fluentui/react';
import { IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonMenu, IonTitle, IonToggle, IonToolbar } from '@ionic/react';
import { DarkCustomizations, DefaultCustomizations } from '@fluentui/theme-samples';
import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';

import { IRootState } from '../store';
import { setDarkMode, setLoading, setTheme } from '../store/home/actions';
import { isAnalyticsEnabled, setAnalyticsEnabled, trackFeatureNavigation } from '../services/analytics';
import { getFeatureContextMeta } from '../config/featureContext';

export const FabricNav = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const location = useLocation();

  // Track expanded state for groups - start empty, will auto-expand based on selection
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Usage statistics opt-out (stored in chrome.storage.local, shared with the popup)
  const [statsEnabled, setStatsEnabled] = useState(true);
  useEffect(() => {
    isAnalyticsEnabled().then(setStatsEnabled).catch(() => undefined);
  }, []);

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(key)) {
        newSet.delete(key);
      } else {
        newSet.add(key);
      }
      return newSet;
    });
  };

  // Helper to find parent key for a given path
  const findParentKey = (pathname: string, links: INavLink[]): string | null => {
    for (const link of links) {
      if (link.links && link.links.length > 0) {
        const childMatch = link.links.find((child) => child.url && pathname.startsWith(child.url));
        if (childMatch) {
          return link.key || null;
        }
      }
    }
    return null;
  };

  const createFeatureLink = (featureKey: string): INavLink => {
    const meta = getFeatureContextMeta(featureKey)
    if (!meta) {
      throw new Error(`Unknown feature context key: ${featureKey}`)
    }
    return {
      name: meta.title,
      url: meta.routes[0],
      key: `${featureKey}Key`,
    }
  }

  const navLinks: INavLink[] = React.useMemo(
    () => [
      createFeatureLink('home'),
      createFeatureLink('scriptlinks'),
      createFeatureLink('pnpjsconsole'),
      createFeatureLink('graphsdkconsole'),
      { ...createFeatureLink('mgtconsole'), disabled: false },
      createFeatureLink('webproperties'),
      { ...createFeatureLink('listproperties'), disabled: false },
      { ...createFeatureLink('spshooter'), disabled: false },
      { ...createFeatureLink('webhooks'), disabled: false },
      { ...createFeatureLink('search'), disabled: false },
      { ...createFeatureLink('fileexplorer'), disabled: false },
      { 
        name: 'Customizers', 
        url: '', 
        key: 'customizersKey',
        isExpanded: expandedGroups.has('customizersKey'),
        links: [
          createFeatureLink('fieldCustomizers'),
          createFeatureLink('formCustomizers'),
        ],
      },
      { ...createFeatureLink('proxy'), disabled: false },
      createFeatureLink('tenantproperties'),
      {
        name: 'Admin section',
        key: 'adminSectionKey',
        url: '',
        isExpanded: expandedGroups.has('adminSectionKey'),
        links: [
          createFeatureLink('siteproperties'),
        ],
      },
      { ...createFeatureLink('queryBuilder'), disabled: false },
      { ...createFeatureLink('siteprovisioning'), disabled: false },
      { ...createFeatureLink('contenttypes'), disabled: false },
      { ...createFeatureLink('themedesigner'), disabled: false },
      { ...createFeatureLink('pagewebparts'), disabled: false },
     /* { name: 'Page editor', url: '/pageeditor', key: 'pageeditorKey', disabled: false },
      { name: 'Modern properties', url: '/modernproperties', key: 'modernpropertiesKey', disabled: false },
      { name: 'App catalog', url: '/appcatalog', key: 'appcatalogKey', disabled: false },*/
    ],
    [expandedGroups]
  );

  const currentLink = navLinks.find((x) => x.url === document.location.pathname);
  const [selectedKey, setSelectedKey] = useState(currentLink?.key ?? 'homeKey');
  const { isDark } = useSelector((state: IRootState) => state.home);

  const toggleDarkTheme = () => {
    document.body.classList.toggle('dark', !isDark);
    dispatch(setTheme(!isDark ? DarkCustomizations : DefaultCustomizations));
    dispatch(setDarkMode(!isDark));
  };

  function getKeyFromPath(pathname: string | undefined, navLinks: INavLink[]): string {
    const flattenLinks = (links: INavLink[]): INavLink[] => {
      return links.reduce<INavLink[]>((acc, link) => {
        acc.push(link)
        if (link.links && link.links.length > 0) {
          acc.push(...flattenLinks(link.links))
        }
        return acc
      }, [])
    }

    const allLinks = flattenLinks(navLinks)
    
    let matched = allLinks
      .filter((link) => link.url && pathname?.startsWith(link.url))
      .sort((a, b) => b.url.length - a.url.length)[0]

    return matched ? matched.key ?? 'homeKey' : navLinks[0]?.key ?? 'homeKey'
  }

  // Auto-expand parent group when navigating to a child
  useEffect(() => {
    const parentKey = findParentKey(location.pathname, navLinks);
    if (parentKey && !expandedGroups.has(parentKey)) {
      setExpandedGroups((prev) => {
        const newSet = new Set(Array.from(prev));
        newSet.add(parentKey);
        return newSet;
      });
    }
    setSelectedKey(getKeyFromPath(location.pathname, navLinks));
  }, [location.pathname]);

  const onRenderLink = (props?: INavLink, defaultRender?: (props?: INavLink) => JSX.Element | null): JSX.Element | null => {
    if (!props) return null;

    // If this is a parent item with sub-links and no URL, make the whole thing toggle
    if (props.links && props.links.length > 0 && !props.url) {
      return (
        <div
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleGroup(props.key!);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            width: '100%',
            cursor: 'pointer',
          }}
        >
          <span>{props.name}</span>
        </div>
      );
    }

    // Default rendering for regular links
    return defaultRender ? defaultRender(props) : null;
  };

  return (
    <IonMenu contentId="main">
      <IonHeader>
        <IonToolbar>
          <IonTitle>
            SP Editor
            <Text style={{ marginLeft: 4 }}>v.{chrome.runtime.getManifest().version}</Text>
          </IonTitle>
          <IonButtons slot="end">
            <TooltipHost content={!isDark ? 'Switch to Dark Mode' : 'Switch to Light Mode'} delay={TooltipDelay.zero}>
              <IonToggle onClick={toggleDarkTheme} color="success" checked={isDark} />
            </TooltipHost>
            <TooltipHost content="Reload SP Editor" delay={TooltipDelay.zero}>
              <IonButton onClick={() => document.location.reload()}>
                <FontIcon iconName="Refresh" />
              </IonButton>
            </TooltipHost>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent no-bounce>
        <ScrollablePane>
          <Nav
            selectedKey={selectedKey}
            onRenderLink={onRenderLink}
            onLinkClick={(event, element) => {
              if (event && element) {
                event.preventDefault();
                
                // Skip parent items - they're handled by onRenderLink
                if (element.links && element.links.length > 0 && !element.url) {
                  return;
                }
                
                const menu = document.querySelector('ion-menu') as any;
                menu && menu.close();
                if (element.key && selectedKey !== element.key) {
                  dispatch(setLoading(false));
                  // Track feature navigation from shared metadata so analytics and nav stay in sync.
                  const contextKey = element.key.replace('Key', '')
                  const featureMeta = getFeatureContextMeta(contextKey)
                  trackFeatureNavigation(contextKey, featureMeta?.title || element.name)
                  navigate(element.url);
                  setSelectedKey(element.key);
                }
              }
            }}
            groups={[
              {
                links: navLinks,
              },
            ]}
          />
        </ScrollablePane>
      </IonContent>
      <IonFooter>
        <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 6 }} styles={{ root: { padding: '6px 12px' } }}>
          <Toggle
            checked={statsEnabled}
            onChange={(_e, checked) => {
              const enabled = !!checked;
              setStatsEnabled(enabled);
              setAnalyticsEnabled(enabled).catch(() => undefined);
            }}
            ariaLabel="Send anonymous usage statistics"
            styles={{ root: { marginBottom: 0 } }}
          />
          <Text variant="small" styles={{ root: { flexGrow: 1 } }}>Send anonymous usage statistics</Text>
          <TooltipHost
            delay={TooltipDelay.zero}
            content="Which SP Editor features are used, with browser, OS, language and country (from your time zone). Never your name, SharePoint URLs, code, queries or AI prompts."
          >
            <Text variant="medium" styles={{ root: { display: 'flex', opacity: 0.75, cursor: 'default' } }}>
              <FontIcon iconName="Info" />
            </Text>
          </TooltipHost>
        </Stack>
      </IonFooter>
    </IonMenu>
  );
};
