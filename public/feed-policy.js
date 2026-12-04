// Phase one: suspend public card discovery, without deleting cards or selections.
// Shared by the UI and server so old URLs cannot bypass the same release policy.
export const FEED_CARDS_ENABLED = false;
