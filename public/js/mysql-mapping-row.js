class MysqlMappingRow
{

    constructor(props)
    {
        this.dom = props.dom;
        this.formatter = props.formatter;
        this.confirmation = props.confirmation;
        this.startJob = props.startJob;
    }

    render(index, mapping, isRunning, shared)
    {
        // shared: the renderers of the mappings list (head, schedule line, paths, edit and delete buttons)
        let destination = mapping.to[0] || {path: '', exists: false};
        return this.dom.h('div', {class: 'mapping'+(mapping.enabled ? '' : ' is-disabled')}, [
            shared.renderHead(index, mapping, [this.dom.pill('MySQL export', 'running')]),
            shared.renderSchedule(index, mapping),
            this.renderConnection(mapping),
            this.dom.h('span', {class: 'arrow', text: '→'}),
            this.dom.h('div', {}, [
                shared.renderPath(destination.path, destination.exists),
                this.renderLatestDump(mapping)
            ]),
            this.dom.h('div', {class: 'filters muted', text: 'Rotate: keeps the '+mapping.rotate
                +' previous dump'+(1 === mapping.rotate ? '' : 's')+' after each export'
                +(0 === mapping.rotate ? ' (none)' : '')+'. Connection saved in environments/'+mapping.environment+'.'}),
            this.renderActions(index, mapping, isRunning, shared)
        ]);
    }

    renderConnection(mapping)
    {
        if(mapping.environmentError){
            return this.dom.h('div', {class: 'path'}, [
                this.dom.h('span', {class: 'danger-text', text: '✗'}),
                this.dom.h('span', {class: 'danger-text', text: mapping.environmentError})
            ]);
        }
        let connection = mapping.connection;
        let ssh = connection.ssh;
        let lines = [
            this.dom.h('div', {class: 'path'}, [
                this.dom.h('span', {class: 'ok-text', text: '✓'}),
                this.dom.h('code', {text: 'MySQL: '+connection.user+'@'+connection.host+':'+connection.port+' / '+connection.database})
            ])
        ];
        if(ssh.enabled){
            lines.push(this.dom.h('div', {class: 'path'}, [
                this.dom.h('span', {class: ssh.keyExists ? 'ok-text' : 'danger-text', text: ssh.keyExists ? '✓' : '✗'}),
                this.dom.h('code', {text: 'SSH tunnel: '+ssh.user+'@'+ssh.host+':'+ssh.port}),
                ssh.keyExists ? '' : this.dom.pill('key not found: '+ssh.keyPath, 'danger')
            ]));
        }
        return this.dom.h('div', {}, lines);
    }

    renderLatestDump(mapping)
    {
        let latest = mapping.latestDump;
        if(0 === latest.count){
            return this.dom.h('div', {class: 'muted', text: 'Not exported yet: '+mapping.namePrefix+'-[date].sql'});
        }
        return this.dom.h('div', {class: 'muted'}, [
            'Latest: ',
            this.dom.h('code', {text: latest.path}),
            ' - '+this.formatSize(latest.size)+', '+this.formatter.formatDateTime(latest.modifiedAt)
                +' ('+this.formatter.plural(latest.count, 'dump', 'dumps')+' in the folder)'
        ]);
    }

    renderActions(index, mapping, isRunning, shared)
    {
        let isBlocked = !mapping.enabled || !!mapping.environmentError;
        return this.dom.h('div', {class: 'mapping-actions'}, [
            this.dom.h('button', {
                type: 'button',
                class: 'small primary',
                text: 'Export',
                'data-run-button': '1',
                'data-mapping-disabled': isBlocked ? '1' : '',
                disabled: isBlocked || isRunning,
                title: !mapping.enabled ? 'Enable the mapping to run it' : 'Dumps the database, then rotates the previous dumps',
                onclick: (event) => {
                    this.confirmation.confirmClick(event.currentTarget, 'Confirm', () => {
                        this.startJob({action: 'mysql-export', mapping: index, expectedFrom: mapping.id});
                    });
                }
            }),
            shared.renderEditButton(index),
            shared.renderDeleteButton(index, mapping)
        ]);
    }

    formatSize(bytes)
    {
        if(1073741824 <= bytes){
            return (Math.round(bytes/1073741824*10)/10)+' GB';
        }
        if(1048576 <= bytes){
            return (Math.round(bytes/1048576*10)/10)+' MB';
        }
        return (Math.round(bytes/1024*10)/10)+' KB';
    }

}
