/**
 * MySQL SQL Writer
 *
 * Writes a database dump in the same format HeidiSQL exports: the SET header, then for every table its
 * "CREATE TABLE IF NOT EXISTS" and its rows as "INSERT INTO ... VALUES" with one tab-indented row per line (split in
 * statements of about 1 MB), and the SET footer that restores the session. Numbers are written as they are, text is
 * quoted and escaped like MySQL does, binary values as 0x... hex. Generated columns are left out of the INSERTs,
 * because MySQL computes them.
 */

const fs = require('fs');
const mysql = require('mysql2');

class MysqlSqlWriter
{

    constructor(props)
    {
        this.connector = props.connector;
        this.isStopped = props.isStopped;
        this.onProgress = props.onProgress || false;
        this.maxStatementBytes = 1024*1024;
        let types = mysql.Types;
        this.numericTypes = [
            types.DECIMAL, types.NEWDECIMAL, types.TINY, types.SHORT, types.LONG, types.INT24, types.LONGLONG,
            types.FLOAT, types.DOUBLE, types.YEAR
        ];
        this.header = [
            '/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;',
            '/*!40101 SET NAMES utf8 */;',
            '/*!50503 SET NAMES utf8mb4 */;',
            '/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;',
            "/*!40103 SET TIME_ZONE='+00:00' */;",
            '/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;',
            "/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;",
            '/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;'
        ];
        this.footer = [
            "/*!40103 SET TIME_ZONE=IFNULL(@OLD_TIME_ZONE, 'system') */;",
            "/*!40101 SET SQL_MODE=IFNULL(@OLD_SQL_MODE, '') */;",
            '/*!40014 SET FOREIGN_KEY_CHECKS=IFNULL(@OLD_FOREIGN_KEY_CHECKS, 1) */;',
            '/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;',
            '/*!40111 SET SQL_NOTES=IFNULL(@OLD_SQL_NOTES, 1) */;'
        ];
        this.out = false;
        this.stats = {tables: 0, rows: 0};
    }

    async write(filePath)
    {
        this.out = fs.createWriteStream(filePath, {encoding: 'utf8'});
        let finished = new Promise((resolve, reject) => {
            this.out.on('finish', resolve);
            this.out.on('error', reject);
        });
        try{
            await this.put(this.header.join('\n')+'\n\n');
            for(let table of await this.listTables()){
                if(this.isStopped()){
                    break;
                }
                await this.writeTable(table);
                this.stats.tables += 1;
            }
            await this.put(this.footer.join('\n')+'\n');
        }finally{
            this.out.end();
        }
        await finished;
        return this.stats;
    }

    async listTables()
    {
        let result = await this.connector.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
        return result.rows.map((row) => {
            return Object.values(row)[0];
        }).sort();
    }

    async writeTable(table)
    {
        let created = await this.connector.query('SHOW CREATE TABLE '+this.name(table));
        let createSql = created.rows[0]['Create Table']
            .replace(/^CREATE TABLE /, 'CREATE TABLE IF NOT EXISTS ')
            .replace(/ AUTO_INCREMENT=\d+/, '');
        await this.put(createSql+';\n\n');
        let columns = await this.insertableColumns(table);
        let rowCount = 0;
        if(0 < columns.length){
            rowCount = await this.writeRows(table, columns);
        }
        // an empty line between tables; like HeidiSQL, a table without rows gets two (its CREATE already ends with one):
        await this.put('\n');
        if(this.onProgress){
            this.onProgress(table, rowCount);
        }
    }

    async insertableColumns(table)
    {
        let result = await this.connector.query(
            'SELECT COLUMN_NAME, EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()'
            +' AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
            [table]
        );
        return result.rows.filter((row) => {
            return !/GENERATED/i.test(String(row.EXTRA || ''));
        }).map((row) => {
            return row.COLUMN_NAME;
        });
    }

    writeRows(table, columns)
    {
        let insertStart = 'INSERT INTO '+this.name(table)+' ('+columns.map((column) => {
            return this.name(column);
        }).join(', ')+') VALUES\n';
        let selectSql = 'SELECT '+columns.map((column) => {
            return this.name(column);
        }).join(', ')+' FROM '+this.name(table);
        return new Promise((resolve, reject) => {
            let fields = [];
            let rowCount = 0;
            let statementBytes = 0;
            let query = this.connector.connection.query({sql: selectSql, rowsAsArray: true});
            let stream = query.stream({highWaterMark: 500});
            query.on('fields', (columnFields) => {
                fields = columnFields;
            });
            stream.on('data', (row) => {
                if(this.isStopped()){
                    stream.destroy();
                    return resolve(rowCount);
                }
                let values = '\t('+row.map((value, index) => {
                    return this.value(value, fields[index]);
                }).join(', ')+')';
                let text;
                if(0 === statementBytes){
                    text = insertStart+values;
                }
                if(0 < statementBytes){
                    text = ',\n'+values;
                }
                statementBytes += Buffer.byteLength(text);
                rowCount += 1;
                this.stats.rows += 1;
                if(statementBytes >= this.maxStatementBytes){
                    text += ';\n';
                    statementBytes = 0;
                }
                if(!this.out.write(text)){
                    stream.pause();
                    this.out.once('drain', () => {
                        stream.resume();
                    });
                }
            });
            stream.on('error', reject);
            stream.on('end', async () => {
                if(0 < statementBytes){
                    await this.put(';\n');
                }
                resolve(rowCount);
            });
        });
    }

    value(value, field)
    {
        if(null === value || undefined === value){
            return 'NULL';
        }
        if(Buffer.isBuffer(value)){
            return 0 === value.length ? "''" : '0x'+value.toString('hex').toUpperCase();
        }
        if('number' === typeof value || 'bigint' === typeof value){
            return String(value);
        }
        if(field && -1 !== this.numericTypes.indexOf(field.columnType) && /^-?[0-9.eE+-]+$/.test(String(value))){
            return String(value);
        }
        return "'"+this.escape(String(value))+"'";
    }

    escape(text)
    {
        return text.replace(/[\0\n\r\x1a\\'"]/g, (character) => {
            if('\0' === character){
                return '\\0';
            }
            if('\n' === character){
                return '\\n';
            }
            if('\r' === character){
                return '\\r';
            }
            if('\x1a' === character){
                return '\\Z';
            }
            return '\\'+character;
        });
    }

    name(identifier)
    {
        return '`'+String(identifier).replace(/`/g, '``')+'`';
    }

    put(text)
    {
        return new Promise((resolve, reject) => {
            if(this.out.write(text)){
                return resolve();
            }
            this.out.once('drain', resolve);
            this.out.once('error', reject);
        });
    }

}

module.exports.MysqlSqlWriter = MysqlSqlWriter;
