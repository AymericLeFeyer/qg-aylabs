import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactSchema, entityIds, onlyParams, isReadOnly, localAgent, pickTools, withoutThinking } from '../moteur/ollama.ts';
import { connectMcp, rpcBody, toolText, type McpClient } from '../moteur/mcp-http.ts';
import { HA_SEUIL, baseline, claudeMcpArgs, haWatch, claudeMcpTools, compare, mcpEnv, mcpUrl, rondeMessage, soucis } from '../moteur/maison.ts';
import { AGENTS } from '../shared/team.ts';

const T = (name: string, annotations?: { readOnlyHint?: boolean }) => ({ name, ...(annotations ? { annotations } : {}) });

test('IA locale : jamais supprimer, redémarrer ni les caméras ; en lecture seule, rien qui écrit', () => {
  const tools = ['ha_search_entities', 'ha_get_state', 'ha_call_service', 'ha_config_set_automation', 'ha_config_remove_automation', 'ha_remove_entity', 'ha_restart', 'ha_manage_backup', 'ha_get_camera_image', 'ha_eval_template', 'ha_bulk_control'].map((n) => T(n));
  const names = (o: Parameters<typeof pickTools>[1]) => pickTools(tools, o).map((t) => t.name);
  assert.deepEqual(names({}), ['ha_search_entities', 'ha_get_state', 'ha_call_service', 'ha_config_set_automation', 'ha_eval_template', 'ha_bulk_control']);
  assert.deepEqual(names({ readOnly: true }), ['ha_search_entities', 'ha_get_state', 'ha_eval_template']);
  assert.deepEqual(names({ allow: ['ha_get_*', 'ha_call_service'] }), ['ha_get_state', 'ha_call_service']);
  // l'avis du serveur l'emporte sur le nom
  assert.equal(isReadOnly(T('ha_get_thing', { readOnlyHint: false })), false);
  assert.equal(isReadOnly(T('do_it', { readOnlyHint: true })), true);
});

test('IA locale : la liste du Domoticien ne laisse passer ni suppression ni caméra', () => {
  const rick = AGENTS.find((a) => a.id === 'domoticien')!;
  assert.equal(rick.reply?.mcp?.server, 'home-assistant');
  assert.equal(rick.launch, undefined, 'pas de session Claude Code : seulement des réponses avec ha-mcp');
  const offered = pickTools(['ha_get_state', 'ha_call_service', 'ha_config_remove_automation', 'ha_remove_device', 'ha_get_camera_snapshot', 'ha_manage_hacs'].map((n) => T(n)), { allow: rick.reply!.mcp!.tools });
  assert.deepEqual(offered.map((t) => t.name), ['ha_get_state', 'ha_call_service']);
});

test('IA locale : la boucle appelle les outils puis répond, sans réflexion ni outil refusé', async () => {
  const called: string[] = [];
  const mcp: McpClient = {
    tools: [{ name: 'ha_get_state', description: 'état' }, { name: 'ha_remove_entity' }],
    call: async (n, a) => { called.push(`${n} ${JSON.stringify(a)}`); return '{"state":"on"}'; },
    close: async () => {},
  };
  const replies = [
    { message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'ha_remove_entity', arguments: {} } }, { function: { name: 'ha_get_state', arguments: { entity_id: 'light.salon' } } }] } },
    { message: { role: 'assistant', content: '<think>hmm</think>La lampe du salon est allumée.' } },
  ];
  const bodies: any[] = [];
  const fake = (async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return new Response(JSON.stringify(replies.shift())); }) as typeof fetch;
  const r = await localAgent({ system: 's', prompt: 'p', mcp, fetch: fake });
  assert.equal(r.text, 'La lampe du salon est allumée.');
  assert.equal(r.cost, 0);
  assert.deepEqual(called, ['ha_get_state {"entity_id":"light.salon"}']);
  assert.deepEqual(bodies[0].tools.map((t: any) => t.function.name), ['ha_get_state']);
  const toolMsgs = bodies[1].messages.filter((m: any) => m.role === 'tool');
  assert.match(toolMsgs[0].content, /refusé/);
  assert.deepEqual(r.calls.map((c) => [c.tool, c.ok, c.write]), [['ha_remove_entity', false, false], ['ha_get_state', true, false]]);
});

test('IA locale : au dernier tour, plus d’outils', async () => {
  const mcp: McpClient = { tools: [{ name: 'ha_get_state' }], call: async () => 'x', close: async () => {} };
  const bodies: any[] = [];
  const fake = (async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body)); bodies.push(b);
    return new Response(JSON.stringify(b.tools ? { message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'ha_get_state', arguments: '{}' } }] } } : { message: { role: 'assistant', content: 'fini' } }));
  }) as typeof fetch;
  const r = await localAgent({ system: 's', prompt: 'p', mcp, fetch: fake, maxSteps: 2 });
  assert.equal(r.text, 'fini');
  assert.equal(bodies.length, 3);
  assert.equal(withoutThinking('<think>a\nb</think>\n ok'), 'ok');
});

test('MCP HTTP : session, SSE, outils et texte des résultats', async () => {
  const seen: { method: string; session: string | null }[] = [];
  const fake = (async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body));
    seen.push({ method: b.method, session: new Headers(init.headers).get('mcp-session-id') });
    if (b.method === 'initialize') return new Response(JSON.stringify({ jsonrpc: '2.0', id: b.id, result: {} }), { headers: { 'content-type': 'application/json', 'mcp-session-id': 'S1' } });
    if (b.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (b.method === 'tools/list') return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { tools: [{ name: 'ha_get_state' }] } })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { content: [{ type: 'text', text: 'on' }] } }), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const c = await connectMcp('http://x/mcp', { fetch: fake });
  assert.deepEqual(c.tools.map((t) => t.name), ['ha_get_state']);
  assert.equal(await c.call('ha_get_state', {}), 'on');
  assert.deepEqual(seen.map((s) => s.session), [null, 'S1', 'S1', 'S1']);
  assert.equal(toolText({ isError: true, content: [{ type: 'text', text: 'boum' }] }), 'ERREUR : boum');
  assert.equal(rpcBody('', 'application/json'), null);
});

test('Le Domoticien : adresse de ha-mcp dans son .env, pas celle de l’app Claude', () => {
  assert.equal(mcpEnv('home-assistant'), 'MCP_HOME_ASSISTANT_URL');
  assert.equal(mcpUrl('home-assistant', {}), null);
  assert.equal(mcpUrl('home-assistant', { MCP_HOME_ASSISTANT_URL: ' http://ha/mcp ' }), 'http://ha/mcp');
});

test('Ronde du Domoticien : alerte après deux rondes, une seule fois, puis « réglé »', () => {
  const raw = JSON.stringify({ u: [{ id: 'light.salon', name: 'Salon' }, { id: 'update.core', name: 'Mise à jour' }], b: [{ id: 'sensor.porte_battery', name: 'Porte', level: 12.4 }] });
  const now = soucis(raw, true);
  assert.deepEqual(now.map((s) => s.label), ['Salon est hors ligne', 'Porte : batterie à 12 %']);
  const r1 = compare({ seen: [], reported: {} }, now);
  assert.equal(r1.nouveaux.length, 0, 'vu une fois : pas encore d’alerte');
  const r2 = compare(r1.next, now);
  assert.equal(r2.nouveaux.length, 2);
  assert.match(rondeMessage(r2.nouveaux, r2.regles)!, /Salon est hors ligne/);
  const r3 = compare(r2.next, now);
  assert.equal(rondeMessage(r3.nouveaux, r3.regles), null, 'déjà dit');
  const r4 = compare(r3.next, now.slice(1));
  assert.deepEqual(r4.regles, ['Salon est hors ligne']);
});

test('IA locale : une action sur une entité jamais lue est refusée (pas de « light.saloon » inventé)', async () => {
  const called: string[] = [];
  const mcp: McpClient = {
    tools: [{ name: 'ha_search_entities' }, { name: 'ha_call_service' }],
    call: async (n, a) => { called.push(n); return n === 'ha_search_entities' ? '[{"entity_id":"light.salon"}]' : 'ok'; },
    close: async () => {},
  };
  const replies = [
    { tool_calls: [{ function: { name: 'ha_call_service', arguments: { domain: 'light', service: 'turn_on', entity_id: 'light.saloon' } } }] },
    { tool_calls: [{ function: { name: 'ha_search_entities', arguments: { query: 'salon' } } }] },
    { tool_calls: [{ function: { name: 'ha_call_service', arguments: { domain: 'light', service: 'turn_on', entity_id: 'light.salon' } } }] },
    { content: 'Allumée.' },
  ];
  const fake = (async () => new Response(JSON.stringify({ message: { role: 'assistant', content: '', ...replies.shift() } }))) as unknown as typeof fetch;
  const r = await localAgent({ system: 's', prompt: 'p', mcp, fetch: fake });
  assert.deepEqual(called, ['ha_search_entities', 'ha_call_service']);
  assert.deepEqual(r.calls.map((c) => [c.tool, c.ok, c.write]), [['ha_call_service', false, true], ['ha_search_entities', true, false], ['ha_call_service', true, true]]);
  assert.deepEqual(entityIds({ a: ['light.x', 'pas une entité'], b: { c: 'sensor.t_1' } }), ['light.x', 'sensor.t_1']);
});

test('IA locale : schémas allégés pour un petit modèle', () => {
  const out = compactSchema({ type: 'object', properties: { q: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, description: 'x'.repeat(300) } } }) as any;
  assert.equal(out.properties.q.type, 'string');
  assert.equal('default' in out.properties.q, false);
  assert.ok(out.properties.q.description.length <= 160);
});

test('Ronde du Domoticien : réponse de ha-mcp (sous result) et point de départ silencieux', () => {
  const raw = JSON.stringify({ success: true, template: 't', result: { u: [{ id: 'light.a', name: 'A' }], b: [{ id: 'sensor.b_battery', name: 'B', level: 5 }] } });
  const now = soucis(raw, true);
  assert.equal(now.length, 2);
  const r = compare(baseline(now), now);
  assert.deepEqual(r.nouveaux.map((s) => s.label), ['B : batterie à 5 %'], 'déjà hors ligne au départ : pas d’alerte ; la batterie, si');
});

test('IA locale : seulement les paramètres utiles d’un outil', () => {
  const out = onlyParams({ type: 'object', properties: { query: {}, registry_type: {}, result_fields: {} }, required: ['query', 'registry_type'] }, ['query']) as any;
  assert.deepEqual(Object.keys(out.properties), ['query']);
  assert.deepEqual(out.required, ['query']);
});

test('Ronde du Domoticien : hors ligne coupé par défaut, batteries gardées', () => {
  const now = soucis(JSON.stringify({ u: [{ id: 'media_player.plex_salon', name: 'Plex' }], b: [{ id: 'sensor.porte_battery', name: 'Porte', level: 8 }] }), false);
  assert.deepEqual(now.map((s) => s.id), ['b:sensor.porte_battery']);
});

test('Ronde du Domoticien : pas d’alerte pour la batterie d’un téléphone', () => {
  const now = soucis(JSON.stringify({ result: { u: [], b: [{ id: 'sensor.iphone_emilie_battery_level', name: 'iPhone', level: 3 }, { id: 'sensor.porte_battery', name: 'Porte', level: 8 }] } }));
  assert.deepEqual(now.map((s) => s.id), ['b:sensor.porte_battery']);
});

test('IA locale : longFetch lit la réponse d’Ollama par node:http (sans le délai de 5 min de fetch)', async () => {
  const { longFetch } = await import('../moteur/ollama.ts');
  const http = await import('node:http');
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ echo: JSON.parse(b), method: req.method })); }); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as { port: number }).port;
  try {
    const res = await longFetch(`http://127.0.0.1:${port}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a: 1 }) });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { echo: { a: 1 }, method: 'POST' });
  } finally { srv.close(); }
});

test('IA locale : bilan par agent pour l’Améliorateur (sans contenu), le plus sollicité d’abord', async () => {
  const { localRunsBrief } = await import('../moteur/maison.ts');
  const now = Date.parse('2026-12-21T12:00:00Z');
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const runs = [
    { at: at(1), agent: 'cuisinier', ms: 40_000, ok: true, calls: 0, failed: 0, writes: 0, chars: 300 },
    { at: at(2), agent: 'domoticien', ms: 90_000, ok: true, calls: 3, failed: 1, writes: 0, chars: 20 },
    { at: at(3), agent: 'domoticien', ms: 420_000, ok: false, calls: 6, failed: 2, writes: 0, chars: 0, error: 'l’IA locale n’a pas fini à temps' },
    { at: at(30 * 24), agent: 'coach', ms: 1000, ok: true, calls: 0, failed: 0, writes: 0, chars: 100 },
  ];
  const b = localRunsBrief(runs, new Map([['domoticien', 'Domoticien'], ['cuisinier', 'Cuisinier']]), now);
  assert.ok(b.indexOf('Domoticien') < b.indexOf('Cuisinier'));
  assert.match(b, /Domoticien : 2 réponses, 1 échec, durée médiane 90 s \(max 90 s\), 9 appels d'outils dont 3 en erreur, 1 réponse presque vide/);
  assert.match(b, /erreurs : l’IA locale n’a pas fini à temps/);
  assert.doesNotMatch(b, /coach/);
  assert.match(localRunsBrief([], new Map(), now), /Aucune réponse/);
});

test('IA locale : la clé des bonnes pratiques de ha-mcp est ajoutée par le moteur, jamais montrée au modèle', async () => {
  const called: [string, Record<string, unknown>][] = [];
  const gated = { type: 'object', properties: { entity_id: { type: 'string' }, enabled: { type: 'boolean' }, BestPracticeKey: { type: 'string' }, MandatoryBPS: { type: 'boolean' } } };
  const mcp: McpClient = {
    tools: [{ name: 'ha_search' }, { name: 'ha_get_skill_guide' }, { name: 'ha_config_set_automation', inputSchema: gated }],
    call: async (n, a) => {
      called.push([n, a]);
      if (n === 'ha_get_skill_guide') return '{"content":"Acknowledgment key: I-HAVE-READ-THE-BEST-PRACTICES-GUIDE-ab12 — strict mode is ON"}';
      return n === 'ha_search' ? '[{"entity_id":"automation.chauffage"}]' : '{"success":true}';
    },
    close: async () => {},
  };
  const replies = [
    { tool_calls: [{ function: { name: 'ha_search', arguments: { query: 'chauffage' } } }] },
    { tool_calls: [{ function: { name: 'ha_config_set_automation', arguments: { entity_id: 'automation.chauffage', enabled: false, BestPracticeKey: 'inventée' } } }] },
    { content: 'Désactivée.' },
  ];
  const bodies: any[] = [];
  const fake = (async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ message: { role: 'assistant', content: '', ...replies.shift() } })); }) as typeof fetch;
  const r = await localAgent({ system: 's', prompt: 'p', mcp, fetch: fake, allow: ['ha_search', 'ha_config_set_automation'] });
  assert.equal(r.text, 'Désactivée.');
  const spec = bodies[0].tools.find((t: any) => t.function.name === 'ha_config_set_automation');
  assert.deepEqual(Object.keys(spec.function.parameters.properties), ['entity_id', 'enabled']);
  assert.deepEqual(called.map(([n]) => n), ['ha_search', 'ha_get_skill_guide', 'ha_config_set_automation']);
  assert.deepEqual(called[2]![1], { entity_id: 'automation.chauffage', enabled: false, BestPracticeKey: 'I-HAVE-READ-THE-BEST-PRACTICES-GUIDE-ab12' });
});

test('Domoticien sur Claude : seul ha-mcp, sa liste plus le guide, jamais supprimer ni Bash ; en interview, rien qui écrit', () => {
  const rick = AGENTS.find((a) => a.id === 'domoticien')!;
  const all = claudeMcpTools('home-assistant', [...rick.reply!.mcp!.tools!, 'ha_config_remove_automation', 'ha_get_camera_image']);
  assert.ok(all.includes('mcp__home-assistant__ha_config_set_automation'));
  assert.ok(all.includes('mcp__home-assistant__ha_get_skill_guide'));
  assert.ok(!all.some((t) => /remove|camera/.test(t)));
  const ro = claudeMcpTools('home-assistant', rick.reply!.mcp!.tools!, true);
  assert.ok(ro.includes('mcp__home-assistant__ha_search') && !ro.some((t) => /set_|call_service|bulk/.test(t)));
  const args = claudeMcpArgs({ file: '/c/mcp.json', server: 'home-assistant', tools: ['ha_search'] });
  assert.deepEqual(args.slice(0, 3), ['--mcp-config', '/c/mcp.json', '--strict-mcp-config']);
  assert.ok(args[args.indexOf('--disallowedTools') + 1]!.split(',').includes('Bash'));
});

test('jsonOnly : le JSON d’une réponse de Claude, sans ```json ni phrase autour', async () => {
  const { jsonOnly } = await import('../moteur/ollama.ts');
  assert.equal(jsonOnly('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(jsonOnly('Voici : {"a":[1,2]} voilà'), '{"a":[1,2]}');
  assert.equal(jsonOnly('[1]'), '[1]');
});

test('Domoticien : ses outils de lecture passent (journaux, intégrations, helpers, détail des automatisations et scripts), même en interview', () => {
  const rick = AGENTS.find((a) => a.id === 'domoticien')!;
  const lit = ['ha_get_logs', 'ha_get_integration', 'ha_config_list_helpers', 'ha_get_system_health', 'ha_config_get_automation', 'ha_config_get_script', 'ha_get_automation_traces'];
  for (const readOnly of [false, true]) {
    const args = claudeMcpArgs({ file: '/c/mcp.json', server: 'home-assistant', tools: rick.reply!.mcp!.tools!, readOnly });
    const allowed = args[args.indexOf('--allowedTools') + 1]!.split(',');
    for (const t of lit) assert.ok(allowed.includes(`mcp__home-assistant__${t}`), `${t} (lecture seule : ${readOnly})`);
  }
  // jamais : installer des mises à jour, recharger ou redémarrer, sauvegardes, HACS, caméras, supprimer ; même si la liste les citait
  const bad = ['ha_manage_updates', 'ha_reload_core', 'ha_restart', 'ha_manage_backup', 'ha_manage_hacs', 'ha_get_hacs_info', 'ha_get_camera_image', 'ha_remove_helpers_integrations', 'ha_config_remove_script'];
  assert.deepEqual(claudeMcpTools('home-assistant', bad), ['mcp__home-assistant__ha_get_skill_guide']);
  assert.ok(!rick.reply!.mcp!.tools!.some((t) => bad.includes(t)));
});

test('Ronde du Domoticien : fuite, fumée, gaz, alarme déclenchée signalés tout de suite, puis « réglé »', () => {
  const raw = JSON.stringify({ success: true, result: { u: [], b: [], a: [
    { id: 'binary_sensor.fuite_cuisine', name: 'Fuite cuisine', kind: 'moisture' },
    { id: 'binary_sensor.detecteur_fumee', name: 'Détecteur salon', kind: 'smoke' },
    { id: 'alarm_control_panel.alarmo', name: 'Alarmo', kind: 'alarm' },
  ] } });
  const now = soucis(raw, false);
  assert.deepEqual(now.map((s) => s.label), ['💧 Fuite d’eau : Fuite cuisine', '🔥 Fumée : Détecteur salon', '🚨 Alarme déclenchée : Alarmo']);
  // première ronde du moteur (point de départ) : un danger part quand même
  const r1 = compare(baseline(now), now);
  assert.equal(r1.nouveaux.length, 3);
  const msg = rondeMessage(r1.nouveaux, r1.regles)!;
  assert.match(msg, /^🚨 ALERTE MAISON :\n• 💧 Fuite d’eau : Fuite cuisine/);
  // vu pour la première fois, sans état d'avant : tout de suite aussi
  assert.equal(compare({ seen: [], reported: {} }, now).nouveaux.length, 3);
  const r2 = compare(r1.next, now);
  assert.equal(rondeMessage(r2.nouveaux, r2.regles), null, 'déjà dit');
  const r3 = compare(r2.next, now.slice(1));
  assert.deepEqual(r3.regles, ['💧 Fuite d’eau : Fuite cuisine']);
  assert.match(rondeMessage(r3.nouveaux, r3.regles)!, /✅ Réglé : 💧 Fuite d’eau/);
});

test('Ronde du Domoticien : le modèle Jinja cherche fuite, fumée, gaz, monoxyde et alarme déclenchée', async () => {
  const { RONDE_TEMPLATE } = await import('../moteur/maison.ts');
  for (const k of ["'moisture'", "'smoke'", "'gas'", "'carbon_monoxide'", "s.domain == 'binary_sensor' and s.state == 'on'", "s.domain == 'alarm_control_panel' and s.state == 'triggered'"]) assert.ok(RONDE_TEMPLATE.includes(k), k);
  // les batteries ne bougent pas
  assert.ok(RONDE_TEMPLATE.includes("s.state | float < 20"));
});

test('Ronde du Domoticien : ha-mcp répond mais pas Home Assistant = injoignable (un seul message)', async () => {
  const { ronde, Indisponible } = await import('../moteur/maison.ts');
  const http = await import('node:http');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      if (!b) return res.end(); // fermeture de session (sans corps)
      const m = JSON.parse(b);
      if (m.method === 'notifications/initialized') { res.statusCode = 202; return res.end(); }
      res.setHeader('content-type', 'application/json');
      if (m.method === 'initialize') res.setHeader('mcp-session-id', 'S');
      const result = m.method === 'tools/list' ? { tools: [{ name: 'ha_eval_template' }] } : m.method === 'tools/call' ? { isError: true, content: [{ type: 'text', text: 'Cannot connect to Home Assistant' }] } : {};
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const before = process.env.MCP_HOME_ASSISTANT_URL;
  process.env.MCP_HOME_ASSISTANT_URL = `http://127.0.0.1:${(srv.address() as { port: number }).port}/mcp`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ronde-'));
  try {
    await assert.rejects(ronde(path.join(dir, 'etat.json')), (e: Error) => e instanceof Indisponible && /Home Assistant ne répond pas/.test(e.message));
  } finally {
    if (before === undefined) delete process.env.MCP_HOME_ASSISTANT_URL; else process.env.MCP_HOME_ASSISTANT_URL = before;
    srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Domoticien : il tutoie Aymeric (consigne du moteur et son CLAUDE.md)', async () => {
  const { LOCAL_TOOLS_RULES } = await import('../moteur/maison.ts');
  const fs = await import('node:fs');
  for (const ro of [false, true]) assert.match(LOCAL_TOOLS_RULES('home-assistant', ro, false), /Tu tutoies Aymeric \(jamais « vous »\)/);
  const md = fs.readFileSync(new URL('../agents/domoticien/CLAUDE.md', import.meta.url), 'utf8');
  assert.match(md, /tu tutoies Aymeric/);
  assert.doesNotMatch(`${md}\n${LOCAL_TOOLS_RULES('home-assistant', false, false)}`.replaceAll('« vous »', ''), /\b(vous|votre|vos)\b/i);
});

test('Ronde du Domoticien : un redémarrage de HA ne fait aucune alerte, une vraie panne une seule, puis le retour', () => {
  const t0 = Date.UTC(2026, 11, 23, 11, 0), err = 'le serveur MCP home-assistant ne répond pas (fetch failed)';
  let w = haWatch({ downSince: null, alerted: false }, t0, err);
  assert.equal(w.message, null, 'coupure qui commence : rien');
  w = haWatch(w.next, t0 + 5 * 60_000, null);
  assert.equal(w.message, null, 'revenu en 5 min (reboot) : rien non plus');
  assert.deepEqual(w.next, { downSince: null, alerted: false });
  w = haWatch({ downSince: null, alerted: false }, t0, err);
  w = haWatch(w.next, t0 + HA_SEUIL, err);
  assert.match(w.message!, /depuis 20 min/);
  assert.match(w.message!, /Modules complémentaires → Home Assistant MCP Server → Redémarrer/);
  const again = haWatch(w.next, t0 + HA_SEUIL + 5 * 60_000, err);
  assert.equal(again.message, null, 'déjà dit : on ne répète pas (même après une relance du moteur, l’état est dans un fichier)');
  const back = haWatch(again.next, t0 + 50 * 60_000, null);
  assert.match(back.message!, /répond de nouveau .* après 50 min/);
  const ha = haWatch({ downSince: t0, alerted: false }, t0 + HA_SEUIL, 'Home Assistant ne répond pas à ha-mcp (timeout)');
  assert.match(ha.message!, /ha-mcp répond, mais Home Assistant ne lui répond pas/);
});

test('routine HACS : ha_manage_updates débloqué pour elle seule, jamais en lecture ni les autres interdits', async () => {
  const { MAJ_OUTILS, majMessage } = await import('../moteur/maison.ts');
  const rick = (await import('../shared/team.ts')).AGENTS.find((a) => a.id === 'domoticien')!;
  const base = rick.reply!.mcp!.tools!;
  assert.ok(!claudeMcpTools('home-assistant', base).includes('mcp__home-assistant__ha_manage_updates'));
  const maj = claudeMcpTools('home-assistant', [...base, 'ha_restart', 'ha_manage_hacs'], false, MAJ_OUTILS);
  assert.ok(maj.includes('mcp__home-assistant__ha_manage_updates'));
  assert.ok(!maj.some((t) => /ha_restart|ha_manage_hacs/.test(t)));
  assert.ok(!claudeMcpTools('home-assistant', base, true, MAJ_OUTILS).includes('mcp__home-assistant__ha_manage_updates'));
  assert.equal(majMessage('RIEN'), null);
  assert.match(majMessage('Mushroom 4.1 → 4.2')!, /HACS[\s\S]*Mushroom/);
});
