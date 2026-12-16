import test from "node:test"
import assert from "node:assert/strict"
import {groupChanges,plan} from "../src/groups.ts"
test("paired implementations stay together and nested module files export as one gitlink",()=>{
 const files=["a.hpp","a.cpp","pkg/a.py","pkg/b.py","doc.md"].map(path=>({path,stats:["1","1"]}))
 const e={from:1,to:0,label:"header"}
 const links=[[e],[e],[],[],[]]
 const groups=groupChanges(files,links)
 assert.ok(groups.some(g=>g.includes(1)&&g.includes(0)))
 const result=plan({files,modules:{pkg:{base:"a",head:"b"}}},groups,links)
 assert.deepEqual(result.layers.flatMap(l=>l.paths).sort(),["a.cpp","a.hpp","doc.md","pkg"])
})
