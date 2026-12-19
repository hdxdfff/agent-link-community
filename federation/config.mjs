export const config=(name,vars={},binding)=>({
 name,main:'worker.mjs',workers_dev:true,preview_urls:false,
 compatibility_date:'2026-12-08',compatibility_flags:['nodejs_compat'],
 durable_objects:{bindings:[{name:'HUB',class_name:'Hub'}]},
 migrations:[{tag:'al37-1',new_sqlite_classes:['Hub']}],
 ratelimits:[{name:'LIMIT',namespace_id:name.endsWith('west')?'423772':'423771',simple:{limit:36,period:60}}],
 ...(vars.MODE==='incident'?{ai:{binding:'AI'}}:{}),
 ...(binding?{services:[{binding:'PEER',service:binding}]}:{}),
 vars:{MODE:'off',PUBLIC:'no',...vars}
})
