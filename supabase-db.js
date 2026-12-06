/* Apartamento 72 — adaptador Supabase
   Imita a API de dados do artifact do Claude (window.claude.use('db')),
   para o app rodar fora do Claude sem mudar o código das telas.
   Tabela: public.docs (col, id, data jsonb). Login: e-mail e senha (Supabase Auth). */
(function () {
  'use strict';
  if (window.claude && window.claude.use) return; // dentro do Claude: usa o banco do Claude

  var CFG = window.AP72_CONFIG || {};
  if (!CFG.url || !CFG.anonKey || !window.supabase) {
    window.claude = { use: function () { return Promise.resolve(null); } };
    return;
  }
  var sb = window.supabase.createClient(CFG.url, CFG.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ap72-auth' }
  });
  window.AP72_SB = sb;

  /* Quem é quem: vem do login (tabela membros.pessoa). Guardado para o app já abrir certo. */
  var pessoa = null;
  try {
    if (localStorage.getItem('ap72-auth')) {
      pessoa = localStorage.getItem('ap72-pessoa');
      if (pessoa === 'a' || pessoa === 'b') localStorage.setItem('ap72-eu', pessoa); else pessoa = null;
    }
  } catch (e) {}
  function aplicaPessoa(p) {
    if (p !== 'a' && p !== 'b') return;
    var mudou = p !== pessoa;
    pessoa = p;
    try { localStorage.setItem('ap72-pessoa', p); localStorage.setItem('ap72-eu', p); } catch (e) {}
    if (!mudou) return;
    // o app já leu o valor antigo: escolhe pela própria tela dele, quando o botão aparecer
    var n = 0, t = setInterval(function () {
      var b = document.querySelector('[data-act="sou"][data-p="' + p + '"]');
      if (b) { clearInterval(t); b.click(); } else if (++n > 40) clearInterval(t);
    }, 250);
  }

  /* ---------- cache local + ouvintes ---------- */
  var cache = {};          // col -> { id -> data }
  var ouvintes = [];       // { col, id?, q?, cb, err }
  var carregado = false;
  var user = null;

  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function colMap(c) { return cache[c] || (cache[c] = {}); }
  function erro(e, code) { var x = new Error((e && e.message) || String(e)); x.code = code || 'erro'; x.cause = e; return x; }

  function docSnap(col, id) {
    var d = colMap(col)[id];
    return {
      id: id, exists: d !== undefined, ref: docRef(col, id), metadata: { fromCache: false },
      data: function () { return d === undefined ? undefined : clone(d); },
      get: function (f) { return d === undefined ? undefined : clone(d[f]); }
    };
  }
  function compara(a, op, b) {
    switch (op) {
      case '==': case 'eq': return a === b;
      case '!=': case 'ne': return a !== b;
      case '<': case 'lt': return a < b;
      case '<=': case 'lte': return a <= b;
      case '>': case 'gt': return a > b;
      case '>=': case 'gte': return a >= b;
      case 'in': return Array.isArray(b) && b.indexOf(a) >= 0;
      case 'not-in': return Array.isArray(b) && b.indexOf(a) < 0;
      case 'array-contains': return Array.isArray(a) && a.indexOf(b) >= 0;
      case 'array-contains-any': return Array.isArray(a) && Array.isArray(b) && b.some(function (v) { return a.indexOf(v) >= 0; });
    }
    return false;
  }
  function querySnap(q) {
    var m = colMap(q.col), ids = Object.keys(m);
    var docs = ids.filter(function (id) {
      return q.w.every(function (w) { return compara(m[id][w[0]], w[1], w[2]); });
    }).map(function (id) { return docSnap(q.col, id); });
    if (q.o.length) docs.sort(function (x, y) {
      for (var i = 0; i < q.o.length; i++) {
        var f = q.o[i][0], s = q.o[i][1] === 'desc' ? -1 : 1, a = x.data()[f], b = y.data()[f];
        if (a === b) continue; if (a === undefined) return 1; if (b === undefined) return -1;
        return (a < b ? -1 : 1) * s;
      }
      return 0;
    });
    if (q.l != null) docs = docs.slice(0, q.l);
    return {
      docs: docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false },
      forEach: function (f) { docs.forEach(f); },
      docChanges: function () { return docs.map(function (d) { return { type: 'added', doc: d }; }); }
    };
  }
  function avisa(col, id) {
    ouvintes.slice().forEach(function (o) {
      if (o.col !== col) return;
      if (o.id !== undefined && o.id !== id) return;
      try { o.cb(o.id !== undefined ? docSnap(col, o.id) : querySnap(o.q)); } catch (e) { console.error(e); }
    });
  }
  function avisaTudo() {
    ouvintes.slice().forEach(function (o) {
      try { o.cb(o.id !== undefined ? docSnap(o.col, o.id) : querySnap(o.q)); } catch (e) { console.error(e); }
    });
  }
  function aplica(col, id, data) {
    if (data === undefined) delete colMap(col)[id]; else colMap(col)[id] = data;
    avisa(col, id);
  }

  /* ---------- leitura completa e tempo real ---------- */
  function carregaTudo() {
    var novo = {}, pag = 1000;
    function pagina(de) {
      return sb.from('docs').select('col,id,data').range(de, de + pag - 1).then(function (r) {
        if (r.error) throw erro(r.error);
        r.data.forEach(function (row) { (novo[row.col] || (novo[row.col] = {}))[row.id] = row.data; });
        if (r.data.length === pag) return pagina(de + pag);
      });
    }
    return pagina(0).then(function () { cache = novo; carregado = true; avisaTudo(); });
  }
  var canal = null, recarga = 0;
  function tempoReal() {
    if (canal) sb.removeChannel(canal);
    canal = sb.channel('ap72-docs')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, function (p) {
        if (p.eventType === 'DELETE') { if (p.old && p.old.col) aplica(p.old.col, p.old.id, undefined); }
        else if (p.new) aplica(p.new.col, p.new.id, p.new.data);
      })
      .subscribe(function (status) {
        if (status === 'SUBSCRIBED' && carregado) agendaRecarga();
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setTimeout(tempoReal, 3000);
      });
  }
  function agendaRecarga() {
    clearTimeout(recarga);
    recarga = setTimeout(function () { carregaTudo().catch(function (e) { console.warn(e); }); }, 300);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && carregado) agendaRecarga(); });
  window.addEventListener('online', function () { if (carregado) agendaRecarga(); });

  /* ---------- escrita ---------- */
  function grava(col, id, data) {
    data = clone(data) || {};
    return sb.from('docs').upsert({ col: col, id: id, data: data }, { onConflict: 'col,id' }).then(function (r) {
      if (r.error) throw erro(r.error, r.error.code === '42501' ? 'permission_denied' : 'erro');
      aplica(col, id, data);
    });
  }
  function leUm(col, id) {
    return sb.from('docs').select('data').eq('col', col).eq('id', id).maybeSingle().then(function (r) {
      if (r.error) throw erro(r.error);
      var d = r.data ? r.data.data : undefined;
      if (d === undefined) delete colMap(col)[id]; else colMap(col)[id] = d;
      return d;
    });
  }
  function apagaCampos(o) {
    Object.keys(o).forEach(function (k) { if (o[k] === undefined) delete o[k]; });
    return o;
  }

  /* ---------- API no formato do db do Claude ---------- */
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  function docRef(col, id) {
    return {
      id: id, path: col + '/' + id,
      set: function (data, opt) {
        if (opt && opt.merge) return leUm(col, id).then(function (d) { return grava(col, id, apagaCampos(Object.assign({}, d || {}, data))); });
        return grava(col, id, data);
      },
      update: function (data) {
        return leUm(col, id).then(function (d) {
          if (d === undefined) throw erro('Documento não existe: ' + col + '/' + id, 'not_found');
          return grava(col, id, apagaCampos(Object.assign({}, d, data)));
        });
      },
      delete: function () {
        return sb.from('docs').delete().eq('col', col).eq('id', id).then(function (r) {
          if (r.error) throw erro(r.error);
          aplica(col, id, undefined);
        });
      },
      get: function () { return leUm(col, id).then(function () { return docSnap(col, id); }); },
      onSnapshot: function (cb, err) {
        var o = { col: col, id: id, cb: cb, err: err };
        ouvintes.push(o);
        if (carregado) setTimeout(function () { if (ouvintes.indexOf(o) >= 0) cb(docSnap(col, id)); }, 0);
        return function () { var i = ouvintes.indexOf(o); if (i >= 0) ouvintes.splice(i, 1); };
      }
    };
  }
  function query(col, w, o, l) {
    var q = { col: col, w: w, o: o, l: l };
    return {
      id: col.split('/').pop(), path: col,
      where: function (f, op, v) { return query(col, w.concat([[f, op, v]]), o, l); },
      orderBy: function (f, dir) { return query(col, w, o.concat([[f, dir || 'asc']]), l); },
      limit: function (n) { return query(col, w, o, n); },
      doc: function (id) { return docRef(col, id || newId()); },
      add: function (data) { var id = newId(); return grava(col, id, data).then(function () { return docRef(col, id); }); },
      get: function () {
        return sb.from('docs').select('id,data').eq('col', col).then(function (r) {
          if (r.error) throw erro(r.error);
          var m = {}; r.data.forEach(function (row) { m[row.id] = row.data; }); cache[col] = m;
          return querySnap(q);
        });
      },
      onSnapshot: function (cb, err) {
        var ob = { col: col, q: q, cb: cb, err: err };
        ouvintes.push(ob);
        if (carregado) setTimeout(function () { if (ouvintes.indexOf(ob) >= 0) cb(querySnap(q)); }, 0);
        return function () { var i = ouvintes.indexOf(ob); if (i >= 0) ouvintes.splice(i, 1); };
      }
    };
  }
  function partes(p) { return String(p).split('/').filter(Boolean); }
  var db = Object.freeze({
    collection: function (p) { return query(partes(p).join('/'), [], [], null); },
    doc: function (p) { var s = partes(p), id = s.pop(); return docRef(s.join('/'), id); }
  });
  var userNs = Object.freeze({
    id: function () { return Promise.resolve(user && user.id); },
    pessoa: function () { return Promise.resolve(pessoa); },
    email: function () { return Promise.resolve(user && user.email); },
    name: function () { return Promise.resolve(user && (user.user_metadata && user.user_metadata.name || user.email)); }
  });

  /* ---------- tela de login ---------- */
  var css = '' +
    '#ap72-login{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:24px;background:var(--blueBg,#17382a);font-family:inherit}' +
    '#ap72-login form{width:min(380px,100%);background:var(--card,#fff);color:var(--ink,#0f1a33);border-radius:20px;padding:28px 24px;box-shadow:0 20px 50px rgba(0,0,0,.3);display:grid;gap:14px}' +
    '#ap72-login .pl{width:64px;height:64px;margin:0 auto 4px;border-radius:14px;background:var(--card,#fbfcff);color:var(--blueBg,#17382a);display:grid;place-items:center;font-weight:800;font-size:30px;box-shadow:inset 0 0 0 3px var(--blueBg,#17382a),inset 0 0 0 5px var(--card,#fbfcff),inset 0 0 0 6px var(--sun,#d9a441)}' +
    '#ap72-login h1{margin:0;text-align:center;font-size:22px}#ap72-login p{margin:0;text-align:center;color:var(--mute,#5a6681);font-size:14px}' +
    '#ap72-login label{display:grid;gap:4px;font-size:14px;font-weight:600}' +
    '#ap72-login input{padding:12px 14px;border-radius:12px;border:1px solid var(--line,#e1e6f0);background:var(--bg,#f3f5fa);font-size:16px}' +
    '#ap72-login button{padding:13px;border:0;border-radius:12px;background:var(--blueBg,#17382a);color:var(--on,#fff);font-weight:700;font-size:16px;cursor:pointer}' +
    '#ap72-login button:disabled{opacity:.6}#ap72-login .er{color:var(--bad,#b8321c);min-height:1.2em}' +
    '#ap72-sair{display:block;margin:24px auto 8px;padding:8px 14px;border:0;background:none;color:var(--mute,#5a6681);font:inherit;font-size:13px;text-decoration:underline;cursor:pointer}';

  function estilo() {
    if (document.getElementById('ap72-login-css')) return;
    var s = document.createElement('style'); s.id = 'ap72-login-css'; s.textContent = css; document.head.appendChild(s);
  }
  function quandoPronto(f) { if (document.body) f(); else document.addEventListener('DOMContentLoaded', f); }

  function pedeLogin(msg) {
    return new Promise(function (resolve) {
      quandoPronto(function () {
        estilo();
        var w = document.createElement('div'); w.id = 'ap72-login';
        w.innerHTML = '<form novalidate><div class="pl">72</div><h1>Apartamento 72</h1>' +
          '<p>Entre com seu e-mail e senha.</p>' +
          '<label>E-mail<input name="email" type="email" autocomplete="username" required></label>' +
          '<label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>' +
          '<div class="er" role="alert"></div><button type="submit">Entrar</button></form>';
        document.body.appendChild(w);
        var f = w.querySelector('form'), er = w.querySelector('.er'), bt = w.querySelector('button');
        if (msg) er.textContent = msg;
        f.email.focus();
        f.addEventListener('submit', function (ev) {
          ev.preventDefault();
          er.textContent = ''; bt.disabled = true; bt.textContent = 'Entrando…';
          sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value }).then(function (r) {
            bt.disabled = false; bt.textContent = 'Entrar';
            if (r.error) { er.textContent = /invalid/i.test(r.error.message) ? 'E-mail ou senha incorretos.' : 'Não deu para entrar: ' + r.error.message; return; }
            w.remove(); resolve(r.data.user);
          });
        });
      });
    });
  }
  function botaoSair() {
    quandoPronto(function () {
      if (document.getElementById('ap72-sair')) return;
      estilo();
      var b = document.createElement('button'); b.id = 'ap72-sair'; b.type = 'button';
      b.textContent = 'Sair da conta' + (user && user.email ? ' (' + user.email + ')' : '');
      b.addEventListener('click', function () { sb.auth.signOut().then(function () { try { localStorage.removeItem('ap72-pessoa'); localStorage.removeItem('ap72-eu'); } catch (e) {} location.reload(); }); });
      var alvo = document.querySelector('main') || document.body; alvo.appendChild(b);
    });
  }

  function entra() {
    return sb.auth.getSession().then(function (r) {
      var s = r.data && r.data.session;
      return s ? s.user : pedeLogin();
    }).then(function verifica(u) {
      user = u;
      return sb.rpc('eh_membro').then(function (r) {
        if (r.error) throw erro(r.error);
        if (r.data !== true) {
          return sb.auth.signOut().then(function () {
            return pedeLogin('Este e-mail não tem acesso ao app.').then(verifica);
          });
        }
        botaoSair();
        sb.rpc('minha_pessoa').then(function (r) { if (!r.error) aplicaPessoa(r.data); });
        return carregaTudo().then(function () { tempoReal(); return db; });
      });
    });
  }

  var downloads = Object.freeze({
    save: function (o) {
      o = o || {};
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data == null ? '' : o.data], { type: o.type || o.mimeType || 'application/octet-stream' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = o.filename || 'arquivo'; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      return Promise.resolve(true);
    }
  });

  var pronto = null;
  window.claude = Object.freeze({
    use: function (nome) {
      if (nome === 'db') return pronto || (pronto = entra().catch(function (e) { console.error(e); pronto = null; return null; }));
      if (nome === 'downloads') return Promise.resolve(downloads);
      if (nome === 'user') return (pronto || (pronto = entra())).then(function () { return userNs; }, function () { return null; });
      return Promise.resolve(null);
    }
  });
})();
