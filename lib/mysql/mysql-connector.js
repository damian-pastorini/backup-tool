/**
 * MySQL Connector
 *
 * Opens the connection of a MySQL mapping from its environment file: straight to host:port, or through an SSH tunnel
 * (ssh2) with a private key, when environment.ssh.enabled is on. The database host and port are then seen from the
 * SSH server, so 127.0.0.1 there is the server itself.
 */

const fs = require('fs');
const mysql = require('mysql2');
const { Client } = require('ssh2');

class MysqlConnector
{

    constructor()
    {
        this.sshClient = false;
        this.connection = false;
        this.connectTimeoutMs = 30000;
        // numbers that don't fit a JavaScript number, and dates, are kept exactly as the server sends them:
        this.connectionOptions = {
            charset: 'utf8mb4',
            dateStrings: true,
            supportBigNumbers: true,
            bigNumberStrings: true,
            decimalNumbers: false,
            multipleStatements: false,
            typeCast: (field, next) => {
                if('JSON' === field.type){
                    return field.string();
                }
                return next();
            }
        };
    }

    async connect(environment)
    {
        let options = Object.assign({}, this.connectionOptions, {
            user: environment.user,
            password: environment.password || '',
            database: environment.database,
            connectTimeout: this.connectTimeoutMs
        });
        if(environment.ssh && true === environment.ssh.enabled){
            options.stream = await this.openTunnel(environment);
        }
        if(!options.stream){
            options.host = environment.host;
            options.port = Number(environment.port) || 3306;
        }
        this.connection = mysql.createConnection(options);
        await new Promise((resolve, reject) => {
            this.connection.connect((error) => {
                return error ? reject(error) : resolve();
            });
        });
        // the dump is written exactly like the data is stored, whatever the server's time zone:
        await this.query("SET SESSION time_zone = '+00:00'");
        return this.connection;
    }

    openTunnel(environment)
    {
        let ssh = environment.ssh;
        let privateKey;
        try{
            privateKey = fs.readFileSync(ssh.keyPath);
        }catch(error){
            return Promise.reject(new Error('Could not read the SSH key '+ssh.keyPath+': '+error.message));
        }
        return new Promise((resolve, reject) => {
            let client = new Client();
            this.sshClient = client;
            client.on('ready', () => {
                client.forwardOut('127.0.0.1', 0, environment.host, Number(environment.port) || 3306, (error, stream) => {
                    if(error){
                        return reject(new Error('The SSH tunnel could not reach '+environment.host+':'+environment.port+': '+error.message));
                    }
                    resolve(stream);
                });
            });
            client.on('error', (error) => {
                reject(new Error('SSH connection to '+ssh.host+' failed: '+error.message));
            });
            client.connect({
                host: ssh.host,
                port: Number(ssh.port) || 22,
                username: ssh.user,
                privateKey: privateKey,
                passphrase: ssh.keyPassword || undefined,
                readyTimeout: this.connectTimeoutMs,
                keepaliveInterval: 15000
            });
        });
    }

    query(sql, values)
    {
        return new Promise((resolve, reject) => {
            this.connection.query(sql, values || [], (error, rows, fields) => {
                return error ? reject(error) : resolve({rows: rows, fields: fields});
            });
        });
    }

    close()
    {
        if(this.connection){
            try{
                this.connection.destroy();
            }catch(error){
                // already closed
            }
            this.connection = false;
        }
        if(this.sshClient){
            try{
                this.sshClient.end();
            }catch(error){
                // already closed
            }
            this.sshClient = false;
        }
    }

}

module.exports.MysqlConnector = MysqlConnector;
