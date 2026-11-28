/**
 * MySQL Export Script
 *
 * Dumps the database of a MySQL mapping of configurations/inspect.config.js (tables and data, in the HeidiSQL format)
 * to its destination folder as [database host]-[tunnel host]-[database]-[Y-m-d-H-i-s].sql, then keeps only the newest
 * "rotate" previous dumps (default 4). The connection data, passwords included, is read from environments/<file>.json.
 * See lib/mysql/run-mysql-export.js.
 *
 * USAGE:
 * - node run-mysql-export.js --mapping=4 (the number of the MySQL mapping, from 1 in the config order)
 * - --triggered-by="schedule: MySQL export #4" is written in the log header (used by the scheduler)
 *
 * Ctrl+C, closing the console window or the "stop" IPC message (panel and scheduler) stop it: the incomplete dump is
 * deleted, no previous dump is removed, and the log is saved. Log: logs/mysql-export-YYYYMMDD-HHMMSS.log
 */

const { RunMysqlExport } = require('./lib/mysql/run-mysql-export');

new RunMysqlExport({args: process.argv.slice(2), rootPath: process.cwd()}).run().catch((error) => {
    console.error('Fatal: '+error.message);
    process.exit(1);
});
