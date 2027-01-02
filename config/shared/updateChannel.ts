/** Stable only takes full GitHub releases; beta takes pre-releases as well. */
export const UPDATE_CHANNELS = ["stable", "beta"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

/** Beta tags are vX.Y.Z-beta.N. They sort below the vX.Y.Z-fr release that follows. */
export function isBetaVersion(version: string): boolean {
  return /^v?\d+\.\d+\.\d+-beta\.\d+$/.test(version);
}

/** A beta installed by hand keeps receiving betas until the user picks a channel. */
export function defaultUpdateChannel(appVersion: string): UpdateChannel {
  return isBetaVersion(appVersion) ? "beta" : "stable";
}
