class MappingEditor
{

    constructor(props)
    {
        this.dom = props.dom;
        this.api = props.api;
        this.panelStatus = props.panelStatus;
        this.messages = props.messages;
        this.panelDialog = props.panelDialog;
        this.cronPreview = props.cronPreview;
        this.cronBuilder = props.cronBuilder;
        this.folderPicker = props.folderPicker;
        this.confirmModal = props.confirmModal;
        this.refresh = props.refresh;
        this.newMappingDefaults = {
            from: '',
            to: [{path: ''}],
            enabled: true,
            allowRemove: false,
            schedule: {enabled: false, cron: ''},
            includeExtensions: [],
            excludeExtensions: ['.tmp', '.log'],
            maxSizeBytes: 0,
            excludeHidden: true,
            excludeSystem: true,
            excludeNames: []
        };
        this.newMysqlDefaults = {
            to: [{path: ''}],
            rotate: 4,
            connection: {
                host: '127.0.0.1',
                port: 3306,
                user: '',
                database: '',
                hasPassword: false,
                ssh: {enabled: false, host: '', port: 22, user: '', keyPath: '', hasKeyPassword: false}
            }
        };
    }

    setup()
    {
        this.dom.byId('add-mapping').addEventListener('click', () => {
            this.openMappingEditor(-1);
        });
    }

    openMappingEditor(index)
    {
        let isNew = 0 > index;
        let editing = isNew ? this.newMappingDefaults : this.panelStatus.data.mappings[index];
        let type = editing.type || 'folders';
        let isWsl = 'wsl' === type;
        let isMysql = 'mysql' === type;
        // the fields of the other types start with the defaults, so the type can be switched while editing:
        let mapping = 'folders' === type ? Object.assign({}, this.newMappingDefaults, editing) : this.newMappingDefaults;
        let wslMapping = isWsl ? editing : {distro: '', to: [{path: ''}], format: 'tar'};
        let mysqlMapping = isMysql ? editing : this.newMysqlDefaults;
        let destinationsList = this.dom.h('div', {});
        for(let destination of mapping.to){
            destinationsList.append(this.buildPathRow(destination.path, true));
        }
        let fromRow = this.buildPathRow(mapping.from, false);
        fromRow.querySelector('input').id = 'mapping-from';
        let errorBox = this.dom.h('div', {class: 'danger-text form-error', hidden: true});
        let folderFields = this.dom.h('div', {class: 'dialog-body-inner'});
        let typeFields = {
            folders: folderFields,
            wsl: this.buildWslFields(wslMapping),
            mysql: this.buildMysqlFields(mysqlMapping)
        };
        let scheduleLabel = this.dom.h('span', {});
        let typeSelect = this.dom.h('select', {id: 'mapping-type', onchange: () => {
            this.showTypeFields(typeSelect.value, typeFields, scheduleLabel);
        }}, [
            this.dom.h('option', {value: 'folders', text: 'Folders Sync', selected: 'folders' === type}),
            this.dom.h('option', {value: 'wsl', text: 'WSL import/export', selected: isWsl}),
            this.dom.h('option', {value: 'mysql', text: 'MySQL export', selected: isMysql})
        ]);
        let wasScheduled = !isNew && !!(editing.schedule && editing.schedule.enabled) && isWsl;
        let form = this.dom.h('div', {class: 'dialog-body-inner'}, [
            this.dom.h('label', {class: 'field', for: 'mapping-type'}, [
                this.dom.h('span', {text: 'Mapping type'}),
                typeSelect
            ]),
            folderFields,
            typeFields.wsl,
            typeFields.mysql,
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {type: 'checkbox', id: 'mapping-enabled', checked: false !== editing.enabled}),
                'Enabled (disabled mappings are skipped by full inspections, syncs and schedules)'
            ]),
            this.buildScheduleFields(editing.schedule || {enabled: false, cron: ''}, scheduleLabel),
            errorBox,
            this.dom.h('div', {class: 'buttons'}, [
                this.dom.h('button', {
                    type: 'button',
                    class: 'primary',
                    text: isNew ? 'Add mapping' : 'Save changes',
                    onclick: () => {
                        this.saveMapping(index, isNew ? '' : editing.id, destinationsList, errorBox, wasScheduled);
                    }
                }),
                this.dom.h('button', {type: 'button', class: 'ghost', text: 'Cancel', onclick: () => {
                    this.dom.byId('dialog').close();
                }})
            ])
        ]);
        folderFields.append(
            this.dom.h('label', {class: 'field', for: 'mapping-from'}, this.dom.h('span', {text: 'Source folder'})),
            fromRow,
            this.dom.h('div', {class: 'field'}, [
                this.dom.h('span', {text: 'Destination folders'}),
                destinationsList,
                this.dom.h('div', {}, this.dom.h('button', {
                    type: 'button',
                    class: 'small',
                    text: 'Add destination',
                    onclick: () => {
                        destinationsList.append(this.buildPathRow('', true));
                    }
                }))
            ]),
            this.buildFilterFields(mapping),
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {
                    type: 'checkbox',
                    id: 'mapping-allow-remove',
                    checked: true === mapping.allowRemove
                }),
                'Allow remove: delete the files of the destinations whose source file was deleted'
                +' (the inspection lists them first, the sync removes only those)'
            ]),
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {type: 'checkbox', id: 'mapping-hidden', checked: mapping.excludeHidden}),
                'Skip hidden files and folders (names starting with ".")'
            ]),
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {type: 'checkbox', id: 'mapping-system', checked: mapping.excludeSystem}),
                'Skip Windows system files (System Volume Information, $RECYCLE.BIN, desktop.ini, Thumbs.db)'
            ])
        );
        this.showTypeFields(typeSelect.value, typeFields, scheduleLabel);
        this.dom.byId('dialog').dataset.mode = 'form';
        this.panelDialog.openDialog(isNew ? 'Add mapping' : 'Edit mapping', [form]);
        this.dom.byId('dialog').addEventListener('close', () => {
            delete this.dom.byId('dialog').dataset.mode;
        }, {once: true});
    }

    showTypeFields(type, typeFields, scheduleLabel)
    {
        for(let fieldsType of Object.keys(typeFields)){
            typeFields[fieldsType].hidden = fieldsType !== type;
        }
        let labels = {
            folders: 'Scheduled: the scheduler inspects this mapping and syncs it when something changed',
            wsl: 'Scheduled: the scheduler exports this distro (it is shut down for the export, then started again if it was running)',
            mysql: 'Scheduled: the scheduler exports this database (and rotates the previous dumps)'
        };
        scheduleLabel.textContent = labels[type];
    }

    buildMysqlFields(mysqlMapping)
    {
        let connection = mysqlMapping.connection;
        let ssh = connection.ssh;
        let destinationRow = this.buildPathRow(mysqlMapping.to[0] ? mysqlMapping.to[0].path : '', false);
        destinationRow.querySelector('input').id = 'mysql-to';
        let sshFields = this.dom.h('div', {class: 'form-grid', hidden: !ssh.enabled}, [
            this.buildTextField('mysql-ssh-host', 'SSH host', ssh.host, 'ssh.example.com'),
            this.buildTextField('mysql-ssh-port', 'SSH port', String(ssh.port || 22), '22', 'number'),
            this.buildTextField('mysql-ssh-user', 'SSH user', ssh.user, 'user'),
            this.buildTextField('mysql-ssh-key', 'SSH key (full path)', ssh.keyPath, 'C:\\Users\\me\\.ssh\\id_rsa'),
            this.buildPasswordField('mysql-ssh-key-password', 'SSH key password', ssh.hasKeyPassword)
        ]);
        return this.dom.h('div', {class: 'dialog-body-inner'}, [
            this.dom.h('div', {class: 'form-grid'}, [
                this.buildTextField('mysql-host', 'Database host', connection.host, '127.0.0.1'),
                this.buildTextField('mysql-port', 'Port', String(connection.port || 3306), '3306', 'number'),
                this.buildTextField('mysql-database', 'Database', connection.database, 'database name'),
                this.buildTextField('mysql-user', 'User', connection.user, 'user'),
                this.buildPasswordField('mysql-password', 'Password', connection.hasPassword)
            ]),
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {type: 'checkbox', id: 'mysql-ssh-enabled', checked: ssh.enabled, onchange: (event) => {
                    sshFields.hidden = !event.currentTarget.checked;
                }}),
                'Connect through an SSH tunnel (the database host and port are then the ones seen from the SSH server,'
                +' usually 127.0.0.1)'
            ]),
            sshFields,
            this.dom.h('label', {class: 'field', for: 'mysql-to'}, this.dom.h('span', {
                text: 'Destination folder (each export is saved there as [database host]-[tunnel host]-[database]-[date].sql)'
            })),
            destinationRow,
            this.buildTextField('mysql-rotate', 'Rotate: previous dumps to keep after each export (0 = keep none)',
                String(undefined === mysqlMapping.rotate ? 4 : mysqlMapping.rotate), '4', 'number'),
            this.dom.h('span', {
                class: 'muted help',
                text: 'The connection, passwords included, is saved in environments/, which is not committed.'
            })
        ]);
    }

    buildPasswordField(id, label, hasSaved)
    {
        return this.dom.h('label', {class: 'field', for: id}, [
            this.dom.h('span', {text: label}),
            this.dom.h('input', {
                type: 'password',
                id: id,
                autocomplete: 'new-password',
                placeholder: hasSaved ? 'saved, leave empty to keep it' : 'none'
            })
        ]);
    }

    buildWslFields(wslMapping)
    {
        let distroSelect = this.dom.h('select', {id: 'mapping-distro'}, [
            this.dom.h('option', {value: wslMapping.distro, text: '' === wslMapping.distro ? 'Loading the distros...' : wslMapping.distro})
        ]);
        this.loadDistros(distroSelect, wslMapping.distro);
        let destinationRow = this.buildPathRow(wslMapping.to[0] ? wslMapping.to[0].path : '', false);
        destinationRow.querySelector('input').id = 'mapping-wsl-to';
        return this.dom.h('div', {class: 'dialog-body-inner'}, [
            this.dom.h('label', {class: 'field', for: 'mapping-distro'}, [
                this.dom.h('span', {text: 'WSL distro to export'}),
                distroSelect
            ]),
            this.dom.h('label', {class: 'field', for: 'mapping-wsl-to'}, this.dom.h('span', {
                text: 'Destination folder (the export is saved there as <distro>.tar, replacing the previous one; an external disk works too)'
            })),
            destinationRow,
            this.dom.h('label', {class: 'field', for: 'mapping-format'}, [
                this.dom.h('span', {text: 'Export format'}),
                this.dom.h('select', {id: 'mapping-format'}, [
                    this.dom.h('option', {value: 'tar', text: 'tar (faster)', selected: 'tar.gz' !== wslMapping.format}),
                    this.dom.h('option', {value: 'tar.gz', text: 'tar.gz (smaller, slower)', selected: 'tar.gz' === wslMapping.format})
                ])
            ])
        ]);
    }

    async loadDistros(select, current)
    {
        let result;
        try{
            result = await this.api.request('/api/wsl/distros');
        }catch(error){
            select.replaceChildren(this.dom.h('option', {value: current, text: 'Could not list the distros: '+error.message}));
            return;
        }
        let options = [];
        if(!result.supported){
            options.push(this.dom.h('option', {value: '', text: 'WSL is only available on Windows'}));
        }
        if(result.supported && 0 === result.distros.length){
            options.push(this.dom.h('option', {value: '', text: 'No WSL distros installed'}));
        }
        let names = result.distros.map((distro) => {
            return distro.name;
        });
        if('' !== current && -1 === names.indexOf(current)){
            options.push(this.dom.h('option', {value: current, text: current+' (not installed now)', selected: true}));
        }
        for(let distro of result.distros){
            options.push(this.dom.h('option', {
                value: distro.name,
                text: distro.name+' ('+(distro.running ? 'running' : 'stopped')+')',
                selected: distro.name === current
            }));
        }
        select.replaceChildren(...options);
    }

    buildFilterFields(mapping)
    {
        return this.dom.h('div', {class: 'form-grid'}, [
            this.buildTextField(
                'mapping-include',
                'Only these extensions (empty = all)',
                mapping.includeExtensions.join(', '),
                '.pdf, .jpg'
            ),
            this.buildTextField(
                'mapping-exclude',
                'Skip these extensions',
                mapping.excludeExtensions.join(', '),
                '.tmp, .log'
            ),
            this.buildTextField(
                'mapping-names',
                'Skip files and folders named',
                mapping.excludeNames.join(', '),
                'node_modules, .git'
            ),
            this.buildTextField(
                'mapping-max-size',
                'Skip files larger than (MB, 0 = no limit)',
                String(Math.round((mapping.maxSizeBytes || 0)/1048576*100)/100),
                '0',
                'number'
            )
        ]);
    }

    buildScheduleFields(schedule, scheduleLabel)
    {
        let preview = this.dom.h('span', {class: 'muted help'});
        let cronInput = this.dom.h('input', {
            type: 'text',
            id: 'mapping-schedule-cron',
            class: 'cron-input',
            value: schedule.cron || '',
            placeholder: 'general schedule',
            spellcheck: 'false',
            'aria-label': 'Own cron expression',
            oninput: () => {
                this.cronPreview.previewCron(cronInput.value, preview, 'Uses the general schedule.');
            }
        });
        this.cronPreview.previewCron(cronInput.value, preview, 'Uses the general schedule.');
        return this.dom.h('div', {class: 'field'}, [
            this.dom.h('span', {text: 'Schedule'}),
            this.dom.h('label', {class: 'check'}, [
                this.dom.h('input', {
                    type: 'checkbox',
                    id: 'mapping-schedule-enabled',
                    checked: true === schedule.enabled
                }),
                scheduleLabel
            ]),
            this.dom.h('div', {class: 'settings-line'}, [
                cronInput,
                this.dom.h('button', {type: 'button', class: 'small', text: 'Edit schedule...', onclick: () => {
                    this.cronBuilder.openCronBuilder(cronInput.value, (expression) => {
                        cronInput.value = expression;
                        this.cronPreview.previewCron(cronInput.value, preview, 'Uses the general schedule.');
                    });
                }}),
                preview
            ]),
            this.dom.h('span', {
                class: 'muted help',
                text: 'Leave the cron empty to use the general schedule, an own cron overrides it.'
            })
        ]);
    }

    buildPathRow(value, isRemovable)
    {
        let input = this.dom.h('input', {
            type: 'text',
            value: value || '',
            spellcheck: 'false',
            placeholder: 'D:\\folder or \\\\server\\share'
        });
        let row = this.dom.h('div', {class: 'path-row'}, [
            input,
            this.dom.h('button', {type: 'button', class: 'small', text: 'Browse...', onclick: () => {
                this.folderPicker.openPicker(input.value, (selectedPath) => {
                    input.value = selectedPath;
                });
            }})
        ]);
        if(isRemovable){
            row.append(this.dom.h('button', {
                type: 'button',
                class: 'small ghost',
                text: 'Remove',
                'aria-label': 'Remove destination',
                onclick: () => {
                    row.remove();
                }
            }));
        }
        return row;
    }

    buildTextField(id, label, value, placeholder, type)
    {
        return this.dom.h('label', {class: 'field', for: id}, [
            this.dom.h('span', {text: label}),
            this.dom.h('input', {
                type: type || 'text',
                id: id,
                value: value,
                placeholder: placeholder,
                spellcheck: 'false',
                min: 'number' === type ? '0' : false,
                step: 'number' === type ? 'any' : false
            })
        ]);
    }

    async saveMapping(index, expectedFrom, destinationsList, errorBox, wasScheduled)
    {
        let isWsl = 'wsl' === this.dom.byId('mapping-type').value;
        let schedule = {
            enabled: this.dom.byId('mapping-schedule-enabled').checked,
            cron: this.dom.byId('mapping-schedule-cron').value
        };
        if(isWsl && schedule.enabled && !wasScheduled){
            let distro = this.dom.byId('mapping-distro').value;
            let isConfirmed = await this.confirmModal.ask({
                title: 'Schedule the export of '+distro+'?',
                lines: [
                    'Scheduled exports run without asking: each one shuts '+distro+' down, exports it and starts it'
                    +' again (only if it was running). Its open terminals and the programs started by hand in it are closed.'
                ],
                dangerLines: ['Each scheduled export overwrites the previous export file.'],
                yes: 'Schedule it',
                no: 'Cancel'
            });
            if(!isConfirmed){
                return;
            }
        }
        if('mysql' === this.dom.byId('mapping-type').value){
            return this.sendMapping(index, expectedFrom, {
                type: 'mysql',
                to: [this.dom.byId('mysql-to').value],
                rotate: this.dom.byId('mysql-rotate').value,
                enabled: this.dom.byId('mapping-enabled').checked,
                schedule: schedule,
                connection: {
                    host: this.dom.byId('mysql-host').value,
                    port: this.dom.byId('mysql-port').value,
                    database: this.dom.byId('mysql-database').value,
                    user: this.dom.byId('mysql-user').value,
                    password: this.dom.byId('mysql-password').value,
                    ssh: {
                        enabled: this.dom.byId('mysql-ssh-enabled').checked,
                        host: this.dom.byId('mysql-ssh-host').value,
                        port: this.dom.byId('mysql-ssh-port').value,
                        user: this.dom.byId('mysql-ssh-user').value,
                        keyPath: this.dom.byId('mysql-ssh-key').value,
                        keyPassword: this.dom.byId('mysql-ssh-key-password').value
                    }
                }
            }, errorBox);
        }
        if(isWsl){
            return this.sendMapping(index, expectedFrom, {
                type: 'wsl',
                distro: this.dom.byId('mapping-distro').value,
                to: [this.dom.byId('mapping-wsl-to').value],
                format: this.dom.byId('mapping-format').value,
                enabled: this.dom.byId('mapping-enabled').checked,
                schedule: schedule
            }, errorBox);
        }
        let destinations = [];
        for(let input of destinationsList.querySelectorAll('input')){
            destinations.push(input.value);
        }
        let mapping = {
            from: this.dom.byId('mapping-from').value,
            to: destinations,
            includeExtensions: this.dom.byId('mapping-include').value,
            excludeExtensions: this.dom.byId('mapping-exclude').value,
            excludeNames: this.dom.byId('mapping-names').value,
            maxSizeBytes: Math.round(Number(this.dom.byId('mapping-max-size').value || 0)*1048576),
            excludeHidden: this.dom.byId('mapping-hidden').checked,
            excludeSystem: this.dom.byId('mapping-system').checked,
            enabled: this.dom.byId('mapping-enabled').checked,
            allowRemove: this.dom.byId('mapping-allow-remove').checked,
            schedule: schedule
        };
        return this.sendMapping(index, expectedFrom, mapping, errorBox);
    }

    async sendMapping(index, expectedFrom, mapping, errorBox)
    {
        let result;
        try{
            if(0 > index){
                result = await this.api.request('/api/mappings', mapping);
            }
            if(0 <= index){
                result = await this.api.request(
                    '/api/mappings/'+index,
                    {expectedFrom: expectedFrom, mapping: mapping},
                    'PUT'
                );
            }
        }catch(error){
            errorBox.textContent = error.message;
            errorBox.hidden = false;
            return;
        }
        this.dom.byId('dialog').close();
        let warnings = result.warnings || [];
        this.messages.showMappingsNotice(
            0 < warnings.length ? 'Saved, with warnings:\n'+warnings.join('\n') : 'Saved.',
            0 < warnings.length ? 'warn' : 'ok'
        );
        await this.refresh();
    }

}
