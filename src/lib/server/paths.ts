import path from 'node:path';

/** Root directory holding one subdirectory per server instance. */
export const SERVERS_DIR = path.resolve(process.env.MC_SERVERS_DIR || '../servers');

/** Per-instance panel configuration file, inside each instance directory. */
export const INSTANCE_CONFIG_FILE = 'panel.json';

/** Java executable, overridable with JAVA_BIN. */
export const JAVA_BIN = process.env.JAVA_BIN || 'java';
