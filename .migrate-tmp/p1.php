<?php require __DIR__.'/db.php';
echo "== catalog-ish tables ==\n";
$like = ['%discount%','%offer%','%stock%','%attribute%','%price%','%promo%','%catalog%','%inventory%','%variant%','%media%','%category%','%brand%','%product%'];
$w = implode(' OR ', array_map(fn($l)=>"TABLE_NAME LIKE '$l'", $like));
foreach(q($pdo,"SELECT TABLE_NAME n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND ($w) ORDER BY n") as $r) echo " - ".$r['n']."\n";
echo "\n== PRODUCTS FULL ==\n";
foreach(q($pdo,"SELECT * FROM products ORDER BY id") as $p){ echo "---- id {$p['id']} ----\n"; foreach($p as $k=>$v){ if($v===null||$v==='') continue; if(is_string($v) && mb_strlen($v)>200) $v=mb_substr($v,0,200).'…[len '.mb_strlen($v).']'; echo "  $k = $v\n"; } }
