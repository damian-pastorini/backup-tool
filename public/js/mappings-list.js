class MappingsList
{

    constructor(props)
    {
        this.dom = props.dom;
        this.api = props.api;
        this.formatter = props.formatter;
        this.panelStatus = props.panelStatus;
        this.messages = props.messages;
        this.confirmation = props.confirmation;
        this.startJob = props.startJob;
        this.openMappingEditor = props.openMappingEditor;
        this.refresh = props.refresh;
        this.confirmModal = props.confirmModal;
        this.wslMappingRow = props.wslMappingRow;
        this.mysqlMappingRow = props.mysqlMappingRow;
        this.sharedRenderers = {
            renderHead: (index, mapping, extraPills) => {
                return this.renderMappingHead(index, mapping, extraPills);
            },
            renderSchedule: (index, mapping) => {
                return this.renderMappingSchedule(index, mapping);
            },
            renderPath: (path, exists) => {
                return this.renderPath(path, exists);
            },
            renderEditButton: (index) => {
                return this.renderEditButton(index);
            },
            renderDeleteButton: (index, mapping) => {
                return this.renderDeleteButton(index, mapping);
            }
        };
    }

    renderMappings()
    {
        let container = this.dom.byId('mappings');
        let mappings = this.panelStatus.data.mappings || [];
        if(0 === mappings.length){
            container.replaceChildren(this.dom.h('p', {
                class: 'danger-text',
                text: this.panelStatus.data.mappingsError || 'No mappings configured.'
            }));
            return;
        }
        let rows = [];
        let docker = this.panelStatus.data.docker || {};
        if(docker.message){
            rows.push(this.dom.h('p', {class: 'warn-text', text: docker.message}));
        }
        let isRunning = this.panelStatus.isJobRunning();
        for(let index = 0; index < mappings.length; index++){
            rows.push(this.renderMapping(index, mappings[index], isRunning));
        }
        rows.push(this.dom.h('p', {
            class: 'muted',
            text: 'Changes are saved in configurations/inspect.config.js. Commit that file in the configuration'
                +' repository to keep its history.'
        }));
        container.replaceChildren(...rows);
    }

    renderMapping(index, mapping, isRunning)
    {
        if('wsl' === mapping.type){
            return this.wslMappingRow.render(index, mapping, isRunning, this.sharedRenderers);
        }
        if('mysql' === mapping.type){
            return this.mysqlMappingRow.render(index, mapping, isRunning, this.sharedRenderers);
        }
        let destinations = [];
        for(let destination of mapping.to){
            destinations.push(this.renderPath(destination.path, destination.exists));
        }
        return this.dom.h('div', {class: 'mapping'+(mapping.enabled ? '' : ' is-disabled')}, [
            this.renderMappingHead(index, mapping, [
                mapping.allowRemove ? this.dom.pill('allow remove: deletes copies of deleted files', 'warn') : ''
            ]),
            this.renderMappingSchedule(index, mapping),
            this.renderPath(mapping.from, mapping.fromExists),
            this.dom.h('span', {class: 'arrow', text: '→'}),
            this.dom.h('div', {}, destinations),
            this.dom.h('div', {class: 'filters muted', text: this.describeFilters(mapping)}),
            this.renderMappingActions(index, mapping, isRunning)
        ]);
    }

    renderMappingHead(index, mapping, extraPills)
    {
        return this.dom.h('div', {class: 'mapping-head'}, [
            this.dom.h('span', {class: 'mapping-number', text: '#'+mapping.number}),
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {type: 'checkbox', checked: mapping.enabled, onchange: (event) => {
                    this.toggleMapping(index, mapping.id, event.currentTarget.checked);
                }}),
                'Enabled'
            ]),
            mapping.enabled
                ? ''
                : this.dom.pill('disabled: skipped by full inspections, syncs and schedules', 'muted')
        ].concat(extraPills || []));
    }

    renderEditButton(index)
    {
        return this.dom.h('button', {type: 'button', class: 'small', text: 'Edit', onclick: () => {
            this.openMappingEditor(index);
        }});
    }

    renderDeleteButton(index, mapping)
    {
        return this.dom.h('button', {type: 'button', class: 'small', text: 'Delete', onclick: (event) => {
            this.confirmation.confirmClick(event.currentTarget, 'Confirm', () => {
                this.deleteMapping(index, mapping.id);
            });
        }});
    }

    renderMappingActions(index, mapping, isRunning)
    {
        let runButtonAttributes = (label, extraClass) => {
            return {
                type: 'button',
                class: 'small'+(extraClass ? ' '+extraClass : ''),
                text: label,
                'data-run-button': '1',
                'data-mapping-disabled': mapping.enabled ? '' : '1',
                disabled: !mapping.enabled || isRunning,
                title: mapping.enabled ? false : 'Enable the mapping to run it'
            };
        };
        return this.dom.h('div', {class: 'mapping-actions'}, [
            this.dom.h('button', Object.assign(runButtonAttributes('Inspect'), {onclick: () => {
                this.startJob({action: 'inspect', mapping: index, expectedFrom: mapping.id});
            }})),
            this.dom.h('button', Object.assign(runButtonAttributes('Sync', 'primary'), {
                title: 'Inspects this mapping, then copies the changes it finds',
                onclick: (event) => {
                    this.confirmation.confirmClick(event.currentTarget, 'Confirm', () => {
                        this.startJob({action: 'sync', mapping: index, expectedFrom: mapping.id, dryRun: false});
                    });
                }
            })),
            this.renderEditButton(index),
            this.renderDeleteButton(index, mapping)
        ]);
    }

    renderMappingSchedule(index, mapping)
    {
        let schedule = mapping.schedule;
        let text = 'Not scheduled';
        let textClass = 'muted';
        if(schedule.enabled && schedule.nextRunAt){
            let source = '' === schedule.cron ? 'general schedule' : 'own schedule';
            text = schedule.description+' ('+source+', '+schedule.effectiveCron+'), next run '
                +this.formatter.formatDateTime(schedule.nextRunAt);
            textClass = '';
        }
        if(schedule.enabled && !schedule.nextRunAt){
            text = 'Scheduled, but not running: '
                +(mapping.enabled ? 'no valid cron here or in the general schedule' : 'the mapping is disabled');
            textClass = 'warn-text';
        }
        return this.dom.h('div', {class: 'mapping-head mapping-schedule'}, [
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {type: 'checkbox', checked: schedule.enabled, onchange: async (event) => {
                    let checkbox = event.currentTarget;
                    if('wsl' === mapping.type && checkbox.checked && !(await this.confirmWslSchedule(mapping.distro))){
                        checkbox.checked = false;
                        return;
                    }
                    this.toggleMappingSchedule(index, mapping.id, checkbox.checked);
                }}),
                'Scheduled'
            ]),
            this.dom.h('span', {class: textClass, text: text})
        ]);
    }

    confirmWslSchedule(distro)
    {
        return this.confirmModal.ask({
            title: 'Schedule the export of '+distro+'?',
            lines: [
                'Scheduled exports run without asking: each one shuts '+distro+' down, exports it and starts it again'
                +' (only if it was running). Its open terminals and the programs started by hand in it are closed.'
            ],
            dangerLines: ['Each scheduled export overwrites the previous export file.'],
            yes: 'Schedule it',
            no: 'Cancel'
        });
    }

    async toggleMappingSchedule(index, expectedFrom, enabled)
    {
        try{
            await this.api.request(
                '/api/mappings/'+index+'/schedule',
                {expectedFrom: expectedFrom, enabled: enabled},
                'PUT'
            );
        }catch(error){
            this.messages.showMappingsNotice(error.message, 'warn');
            await this.refresh();
            return;
        }
        this.messages.showMappingsNotice(
            'Mapping #'+(index+1)+' schedule turned '+(enabled ? 'on' : 'off')
                +'. The scheduler picks it up within a minute.',
            'ok'
        );
        await this.refresh();
    }

    async toggleMapping(index, expectedFrom, enabled)
    {
        try{
            await this.api.request(
                '/api/mappings/'+index+'/enabled',
                {expectedFrom: expectedFrom, enabled: enabled},
                'PUT'
            );
        }catch(error){
            this.messages.showMappingsNotice(error.message, 'warn');
        }
        if(!enabled){
            this.messages.showMappingsNotice(
                'Mapping #'+(index+1)+' disabled: full inspections and syncs skip it.',
                'ok'
            );
        }
        if(enabled){
            this.messages.showMappingsNotice('Mapping #'+(index+1)+' enabled.', 'ok');
        }
        await this.refresh();
    }

    async deleteMapping(index, expectedFrom)
    {
        try{
            await this.api.request('/api/mappings/'+index+'?from='+encodeURIComponent(expectedFrom), false, 'DELETE');
        }catch(error){
            this.messages.showMappingsNotice(error.message, 'warn');
            return;
        }
        this.messages.showMappingsNotice('Mapping deleted: '+expectedFrom, 'ok');
        await this.refresh();
    }

    renderPath(path, exists)
    {
        return this.dom.h('div', {class: 'path'}, [
            this.dom.h('span', {
                class: exists ? 'ok-text' : 'danger-text',
                title: exists ? 'Found' : 'Not found',
                text: exists ? '✓' : '✗'
            }),
            this.dom.h('code', {text: path}),
            exists ? '' : this.dom.pill('not found', 'danger')
        ]);
    }

    describeFilters(mapping)
    {
        let parts = [];
        if(0 < mapping.includeExtensions.length){
            parts.push('only '+mapping.includeExtensions.join(' '));
        }
        if(0 < mapping.excludeExtensions.length){
            parts.push('skips '+mapping.excludeExtensions.join(' '));
        }
        if(mapping.excludeHidden){
            parts.push('skips hidden');
        }
        if(mapping.excludeSystem){
            parts.push('skips system files');
        }
        if(0 < mapping.excludeNames.length){
            parts.push('skips '+mapping.excludeNames.join(', '));
        }
        if(0 < mapping.maxSizeBytes){
            parts.push('max '+Math.round(mapping.maxSizeBytes/1048576)+' MB');
        }
        return 0 === parts.length ? 'No filters' : 'Filters: '+parts.join(' - ');
    }

}
