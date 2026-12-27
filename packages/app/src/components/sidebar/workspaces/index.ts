export {
  SidebarModelProvider,
  useSidebarDisplayModel,
  useSidebarEntriesMap,
  useSidebarListMeta,
  useSidebarModel,
  useSidebarModelPortalBridge,
  type SidebarDisplayModel,
  type SidebarEntriesStore,
  type SidebarListMeta,
  type SidebarModel,
} from "./model";
export { SidebarWorkspaceList, type SidebarWorkspaceListProps } from "./internal/sidebar-list";
export type {
  CreateTarget,
  Fold,
  Header,
  ProjectHeaderMenu,
  SidebarRowPlacement,
  SidebarSection,
} from "./internal/types";
export { SidebarWorkspaceSwitchProvider } from "./internal/sidebar-workspace-switch-context";
