<?php
// local DB bootstrap from repo env files
function envs($p){$o=[];foreach(file($p,FILE_IGNORE_NEW_LINES|FILE_SKIP_EMPTY_LINES) as $l){$l=trim($l);if($l===''||$l[0]==='#')continue;if(!str_contains($l,'='))continue;[$k,$v]=explode('=',$l,2);$v=trim($v);if((str_starts_with($v,'"')&&str_ends_with($v,'"'))||(str_starts_with($v,"'")&&str_ends_with($v,"'")))$v=substr($v,1,-1);$o[$k]=$v;}return $o;}
$root=envs(__DIR__.'/../.env'); $srv=envs(__DIR__.'/../server/.env');
$db=$srv['DB_DATABASE']??$root['MYSQL_DATABASE'];
$user=$srv['DB_USERNAME']??$root['MYSQL_USER'];
$pass=$srv['DB_PASSWORD']??$root['MYSQL_PASSWORD'];
$host=$srv['DB_HOST']??'127.0.0.1'; $port=$srv['DB_PORT']??'3306';
$pdo=new PDO("mysql:host=$host;port=$port;dbname=$db;charset=utf8mb4",$user,$pass,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
function q($pdo,$sql,$args=[]){$st=$pdo->prepare($sql);$st->execute($args);return $st->fetchAll(PDO::FETCH_ASSOC);}
