async function main() {
  const q = 'query { __type(name: "MediaCoverImage") { fields { name type { name kind ofType { name kind ofType { name kind } } } } } }';
  try {
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q }) });
    const t = await r.text();
    const fields = JSON.parse(t).data.__type.fields;
    for (const f of fields) console.log(f.name, JSON.stringify(f.type));
  } catch (e) { console.log('FAIL', e.message); }
}
main();
