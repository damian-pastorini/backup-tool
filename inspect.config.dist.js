/**
 * Example settings and mappings config.
 *
 * Copy this file to configurations/inspect.config.js and replace the example paths with your own folders, or add the
 * mappings from the web panel. The configurations folder is ignored by the app repository, so your local paths are
 * never committed with the app.
 *
 * settings.modifiedTimeThresholdMs: a same-size file only counts as changed when its source is newer by more than this
 * (2000 suits FAT32/exFAT disks, 0 means an exact match). The --modified-time-threshold flag overrides it.
 * settings.schedule: the general schedule (a cron expression), used by the scheduled mappings without a cron of their own.
 * settings.logs: removes logs older than keepDays; set removeOldLogs to false to keep every log.
 * enabled: false keeps a mapping in the file but skips it in full inspections, syncs and schedules.
 * allowRemove: true also deletes, from the destinations, the copies of files deleted from the source (off by default).
 * schedule: when enabled, the scheduler inspects the mapping and syncs it when something changed, with its own cron or,
 * if it's empty, the general one.
 * type: 'wsl' makes a WSL mapping (Windows only): it exports the distro to <to[0]>\<distro>.tar (or .tar.gz), replacing
 * the previous export; when scheduled, it exports without asking. See "WSL mappings" in README.md.
 * type: 'mysql' makes a MySQL mapping: it dumps a database to <to[0]> as [host]-[tunnel host]-[database]-[date].sql and
 * keeps the last "rotate" previous dumps. Its connection, passwords included, is in environments/<environment>, which
 * the web panel writes; never put passwords here. See "MySQL mappings" in README.md.
 */

module.exports = {
    settings: {
        modifiedTimeThresholdMs: 2000,
        schedule: {
            enabled: true,
            cron: '0 3 * * *'
        },
        logs: {
            removeOldLogs: true,
            keepDays: 30
        }
    },
    mappings: [
        {
            from: 'C:\\source\\documents',
            to: ['X:\\backup-1\\documents', 'Y:\\backup-2\\documents'],
            enabled: true,
            allowRemove: false,
            schedule: {
                enabled: true,
                cron: ''
            },
            includeExtensions: [],
            excludeExtensions: ['.tmp', '.log'],
            maxSizeBytes: 0,
            excludeHidden: true,
            excludeSystem: true,
            excludeNames: []
        },
        {
            from: 'C:\\source\\photos',
            to: ['Y:\\backup-2\\photos'],
            enabled: true,
            allowRemove: false,
            schedule: {
                enabled: true,
                cron: '0 */6 * * *'
            },
            includeExtensions: [],
            excludeExtensions: ['.tmp', '.log'],
            maxSizeBytes: 0,
            excludeHidden: true,
            excludeSystem: true,
            excludeNames: []
        },
        {
            type: 'wsl',
            distro: 'Ubuntu-24.04',
            to: ['X:\\backup-1\\wsl'],
            format: 'tar',
            enabled: true,
            schedule: {
                enabled: false,
                cron: '0 4 * * 0'
            }
        },
        {
            type: 'mysql',
            environment: '127_0_0_1-reldens.json',
            to: ['X:\\backup-1\\databases'],
            rotate: 4,
            enabled: true,
            schedule: {
                enabled: true,
                cron: '30 2 * * *'
            }
        }
    ]
};
