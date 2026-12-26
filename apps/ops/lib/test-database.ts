/**
 * The database package as the app code sees it. Test only.
 *
 * tsx keeps one copy of the package for `import()` and another for the app's
 * own imports, each with its own pool. A test that imports the package directly
 * closes only its copy, and the other holds the process open for ten seconds.
 */
import * as database from "@perfume-aura/db";

export { database };
