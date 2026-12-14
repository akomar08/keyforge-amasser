declare const __AMASSER_BUILD__: string | undefined;

/**
 * Build is the commit of a local build, with "-dirty" when the checkout had
 * changes. A store build (--pack) has "". The build script sets it.
 */
export const build = typeof __AMASSER_BUILD__ === "string" ? __AMASSER_BUILD__ : "";
