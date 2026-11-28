class ConfirmModal
{

    constructor(props)
    {
        this.dom = props.dom;
        this.resolve = false;
    }

    setup()
    {
        this.dom.byId('confirm-yes').addEventListener('click', () => {
            this.answer(true);
        });
        this.dom.byId('confirm-no').addEventListener('click', () => {
            this.answer(false);
        });
        // Esc closes the dialog, that's a No:
        this.dom.byId('confirm-dialog').addEventListener('close', () => {
            // the close event comes late: when another question opened in between, it's not for that one
            if(!this.dom.byId('confirm-dialog').open){
                this.answer(false);
            }
        });
    }

    ask(options)
    {
        // options: {title, lines: [], dangerLines: [], yes, no}
        this.answer(false);
        let children = [];
        for(let line of options.lines || []){
            children.push(this.dom.h('p', {text: line}));
        }
        for(let line of options.dangerLines || []){
            children.push(this.dom.h('p', {class: 'danger-alert', text: line}));
        }
        this.dom.byId('confirm-title').textContent = options.title || 'Confirm';
        this.dom.byId('confirm-body').replaceChildren(...children);
        this.dom.byId('confirm-yes').textContent = options.yes || 'Yes';
        this.dom.byId('confirm-no').textContent = options.no || 'No';
        let dialog = this.dom.byId('confirm-dialog');
        return new Promise((resolve) => {
            this.resolve = resolve;
            if(!dialog.open){
                dialog.showModal();
            }
        });
    }

    answer(value)
    {
        if(!this.resolve){
            return;
        }
        let resolve = this.resolve;
        this.resolve = false;
        let dialog = this.dom.byId('confirm-dialog');
        if(dialog.open){
            dialog.close();
        }
        resolve(value);
    }

}
