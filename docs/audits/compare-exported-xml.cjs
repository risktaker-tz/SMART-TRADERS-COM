// Audit exported XML trees without accessing browser application state.
const fs=require('node:fs');
const {DOMParser}=require('@xmldom/xmldom');
const paths=process.argv.slice(2,4);
const reportPath=process.argv[4];
if(paths.length!==2 || !reportPath) throw new Error('Expected before XML, after XML and report path.');
function canonical(node){
 const attributes=Object.fromEntries(Array.from(node.attributes||[]).filter(a=>a.name!=='xmlns').map(a=>[a.name,a.value]).sort(([a],[b])=>a.localeCompare(b)));
 const children=Array.from(node.childNodes).filter(n=>n.nodeType===1);
 const semanticText=['field','comment','data','variable'].includes(node.localName);
 return {tag:node.nodeName,attributes,...(children.length?{children:children.map(canonical)}:{text:semanticText?node.textContent:node.textContent.trim()===''?'':node.textContent})};
}
const trees=paths.map(p=>canonical(new DOMParser().parseFromString(fs.readFileSync(p,'utf8'),'text/xml').documentElement));
const issues=[];
function compare(a,b,path='$'){
 if(JSON.stringify(a)===JSON.stringify(b)) return;
 if(a==null || b==null || typeof a!=='object' || typeof b!=='object'){issues.push({path,expected:a,actual:b});return;}
 for(const key of new Set([...Object.keys(a),...Object.keys(b)])) compare(a[key],b[key],path+'.'+key);
}
compare(...trees);
const report={scope:'Complete exported XML trees: mode/schema metadata, element order, IDs, connections, attributes, all fields, variables, mutations, layout, comments and data; namespace declarations and formatting-only nonsemantic whitespace excluded.',paths,passed:issues.length===0,issues};
fs.writeFileSync(reportPath,JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if(issues.length)process.exitCode=1;
