// Switches on what only the tests need. The build puts the value in, and the package leaves the rest out.
declare const TESTING: boolean | undefined;
export const testing: boolean = typeof TESTING !== 'undefined' && TESTING;
