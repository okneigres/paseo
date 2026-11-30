// The pieces a process needs to stand in for a daemon on the relay: register a serverId, admit
// end-to-end encrypted client sockets, mint pairing offers, and read the permission each message
// type requires. Used by packages/filter (docs/fork/workspace-map-and-filter.md).
export { startRelayTransport, type RelayTransportController } from "./relay-transport.js";
export {
  admitSecuredRelaySocket,
  type SecuredRelaySocket,
} from "./websocket/secure-relay-ingress.js";
export { createConnectionOfferV2, encodeOfferToFragmentUrl } from "./connection-offer.js";
export {
  requiredPermissionForInbound,
  requiredPermissionForOutbound,
  type PermissionRequirement,
} from "./authorization/operation-permissions.js";
