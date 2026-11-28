/*
 * Language and store state for the GitHub Pages site. The HTML is written in English, so the page
 * works without JavaScript; this script swaps the text to Portuguese or Spanish when the browser
 * (or the selector, or ?lang=) asks for it.
 *
 * To translate a new string: give the element data-i18n="key" (text), data-i18n-html="key" (text
 * with links) or data-i18n-attr="attr:key", then add the key to BOTH dictionaries below.
 */
(function () {
  'use strict';

  /** Chrome Web Store page. Empty until the listing is live: the page then shows "Coming soon". */
  var CWS_URL = '';

  var REPO = 'https://github.com/localxcrm/gmb-local-search-grid';

  var pt = {
    skip: 'Pular para o conteúdo',
    'nav.label': 'Principal',
    'nav.features': 'Funções',
    'nav.compare': 'Comparativo',
    'nav.contribute': 'Contribua',
    'lang.label': 'Idioma',
    'hero.eyebrow': 'Extensão grátis para o Chrome · sem conta',
    'hero.title': 'SEO local direto no Google Maps.',
    'hero.lead':
      'Veja as categorias de cada empresa na lista, audite um perfil em um clique, confira posições de qualquer ponto do mapa e transforme tudo num mapa de calor. Grátis para sempre, com as suas próprias chaves de API.',
    'cta.store': 'Adicionar ao Chrome, grátis',
    'cta.install': 'Instalar agora',
    'cta.github': 'Ver no GitHub',
    'cta.soon': 'Em breve na Chrome Web Store',
    'facts.label': 'Destaques',
    'facts.free': '100% grátis, sem plano pago',
    'facts.keys': 'Suas chaves ficam no seu navegador',
    'facts.langs': 'English, Português, Español',
    'shot.alt':
      'O painel lateral da extensão ao lado do Google Maps, com um mapa de calor de posições do Geogrid',
    'features.eyebrow': 'O que ela faz',
    'features.title': 'Cinco ferramentas onde você já trabalha',
    'f1.alt':
      'Lista de resultados do Google Maps com as categorias principal e secundárias de cada empresa',
    'f1.title': 'Categorias na lista',
    'f1.body':
      'Pesquise no Google Maps e cada empresa mostra as categorias principal e secundárias, direto nos resultados.',
    'f2.alt': 'Auditoria de perfil com Place ID, CID, coordenadas e checklist de perfil completo',
    'f2.title': 'Auditoria de perfil em um clique',
    'f2.body':
      'Place ID, CID, coordenadas e um checklist de perfil completo, prontos para copiar. As auditorias de avaliações e de posts carregam tudo o que a página tem.',
    'f3.alt': 'Teleport: resultados do Google Maps vistos de outro ponto do mapa',
    'f3.title': 'Teleport',
    'f3.body':
      'Veja em que posição uma empresa aparece a partir de qualquer ponto do mapa, sem sair da sua mesa.',
    'f4.alt': 'Mapa de calor do Geogrid com as posições ao redor de uma empresa',
    'f4.title': 'Mapa de calor do Geogrid',
    'f4.body':
      'Posições de até cinco palavras-chave numa grade, como mapa de calor: veja exatamente onde você ganha e onde os concorrentes dominam.',
    'f5.alt': 'Local Scan alinhando os concorrentes e as categorias que faltam para você',
    'f5.title': 'Local Scan',
    'f5.body':
      'Alinha todos os concorrentes da lista e mostra as categorias que faltam para você. A IA escreve respostas, posts e correções com a sua chave da OpenAI ou da Anthropic.',
    'tag.nokey': 'Não precisa de chave',
    'tag.dfs': 'Chave do DataForSEO · cerca de US$ 0,002 por ponto',
    'tag.dfsai': 'Chave do DataForSEO / de IA',
    'keys.eyebrow': 'Grátis, com as suas chaves',
    'keys.title': 'Sem intermediário. Você paga aos provedores só o que usar.',
    'keys.body':
      'Categorias, auditoria de perfil, avaliações, posts e Teleport funcionam sem chave nenhuma. Os scans usam a sua conta do DataForSEO; a IA usa a sua chave da OpenAI ou da Anthropic. As chaves ficam cifradas no seu navegador e vão direto para o provedor: nunca para nós.',
    'keys.dfs': 'Geogrid, Local Scan e auditorias',
    'keys.dfsCta': 'Pegue sua chave da API do DataForSEO',
    'keys.ai': 'Respostas, posts e sugestões com IA',
    'keys.ref':
      'O link do DataForSEO é um link de indicação: ajuda a manter o projeto e não custa nada a mais para você.',
    'compare.eyebrow': 'Comparativo',
    'compare.title': 'O que você leva e quanto custa',
    'compare.intro':
      'Com base nas páginas públicas de cada empresa, lidas em 28 de novembro de 2026. Preços mudam: confira a página da empresa antes de decidir. “Não informado” quer dizer que as páginas delas não dizem.',
    'compare.foot':
      'Os nomes são marcas dos seus donos; não temos ligação com nenhum deles. Viu algo errado? <a href="' +
      REPO +
      '/issues/new?template=bug_report.yml">Avise no GitHub</a> que a gente corrige.',
    'cmp.feature': 'Função',
    'row.type': 'Tipo',
    'row.price': 'Plano pago mais barato',
    'row.free': 'Opção grátis',
    'row.geogrid': 'Rastreio de posição em geogrid',
    'row.cats': 'Categorias de qualquer empresa',
    'row.profile': 'Auditoria de perfil',
    'row.reviews': 'Auditoria de avaliações',
    'row.posts': 'Auditoria de posts',
    'row.scan': 'Scan de concorrentes',
    'row.teleport': 'Posição a partir de outro local',
    'row.ai': 'Funções de IA',
    'row.pdf': 'Relatório em PDF',
    'row.byok': 'Usa as suas próprias chaves de API',
    'st.yes': 'Sim',
    'st.partial': 'Parcial',
    'st.unknown': 'Não informado',
    'st.no': 'Não consta',
    'cmp.type.ext': 'Extensão do Chrome',
    'cmp.type.web': 'App web',
    'cmp.price.us': 'Grátis',
    'cmp.price.lf': 'US$ 24,99/mês',
    'cmp.price.bl': 'US$ 41/mês ou US$ 369/ano',
    'cmp.price.ws': 'US$ 10/mês',
    'cmp.price.ge': 'US$ 30/mês ou US$ 180/ano por usuário',
    'cmp.price.ls': 'US$ 249 pagamento único; US$ 29/mês a partir de 16/12/2026',
    'cmp.free.us':
      'Tudo, sempre. Dados dos scans a preço de custo na sua chave do DataForSEO (cerca de US$ 0,002 por ponto)',
    'cmp.free.lf': '100 créditos grátis',
    'cmp.free.bl': 'Teste de 14 dias',
    'cmp.free.ws': '200 créditos grátis',
    'cmp.free.ge': 'Plano grátis, 5 usos por mês',
    'cmp.free.ls': 'Nenhuma (reembolso em 14 dias)',
    'cmp.note.ownkey': 'Com a sua chave',
    'cmp.note.catsReport': 'Só dentro de relatórios e auditorias, não na lista do Maps',
    'cmp.note.catsUs': 'A principal e todas as secundárias, direto na lista do Maps',
    'cmp.note.print': 'Salvar como PDF pela janela de impressão',
    'install.eyebrow': 'Instalação',
    'install.title': 'Instale em quatro passos',
    'install.why':
      'Enquanto ela não está na Chrome Web Store, você pode instalar direto do GitHub.',
    'install.s1':
      'Baixe <a href="' +
      REPO +
      '/releases/latest">a versão mais recente</a> (o arquivo <code>.zip</code>) e descompacte.',
    'install.s2': 'Abra <code>chrome://extensions</code> no Chrome.',
    'install.s3': 'Ligue o <strong>Modo do desenvolvedor</strong> (no canto superior direito).',
    'install.s4':
      'Clique em <strong>Carregar sem compactação</strong> e escolha a pasta descompactada. Depois abra o Google Maps.',
    'contribute.eyebrow': 'Feita às claras',
    'contribute.title': 'Ajude a melhorar',
    'c1.title': 'Código no GitHub',
    'c1.body':
      'Leia o código, faça um fork e mande um pull request. Toda mudança é revisada antes de sair.',
    'c2.title': 'Sugira uma ideia',
    'c2.body': 'Peça uma função ou uma atualização, ou relate um bug. Não precisa programar.',
    'c3.title': 'Me pague um café ☕',
    'c3.body': 'A extensão é grátis. Um café ajuda a mantê-la.',
    'footer.license':
      'Código-fonte disponível sob <a href="' +
      REPO +
      '/blob/main/LICENSE">MIT + Commons Clause</a>: livre para usar, alterar e compartilhar; vender não é permitido.',
    'footer.google':
      'Sem afiliação, endosso ou patrocínio do Google LLC. Google e Google Maps são marcas registradas do Google LLC.',
    'footer.privacy': 'Política de privacidade',
  };

  var es = {
    skip: 'Saltar al contenido',
    'nav.label': 'Principal',
    'nav.features': 'Funciones',
    'nav.compare': 'Comparativa',
    'nav.contribute': 'Contribuye',
    'lang.label': 'Idioma',
    'hero.eyebrow': 'Extensión gratis para Chrome · sin cuenta',
    'hero.title': 'SEO local dentro de Google Maps.',
    'hero.lead':
      'Ve las categorías de cada negocio en la lista, audita un perfil en un clic, revisa posiciones desde cualquier punto del mapa y conviértelas en un mapa de calor. Gratis para siempre, con tus propias claves de API.',
    'cta.store': 'Agregar a Chrome, gratis',
    'cta.install': 'Instalar ahora',
    'cta.github': 'Ver en GitHub',
    'cta.soon': 'Pronto en Chrome Web Store',
    'facts.label': 'Lo más destacado',
    'facts.free': '100% gratis, sin plan de pago',
    'facts.keys': 'Tus claves se quedan en tu navegador',
    'facts.langs': 'English, Português, Español',
    'shot.alt':
      'El panel lateral de la extensión junto a Google Maps, con un mapa de calor de posiciones de Geogrid',
    'features.eyebrow': 'Qué hace',
    'features.title': 'Cinco herramientas donde ya trabajas',
    'f1.alt':
      'Lista de resultados de Google Maps con las categorías principal y secundarias de cada negocio',
    'f1.title': 'Categorías en la lista',
    'f1.body':
      'Busca en Google Maps y cada negocio muestra sus categorías principal y secundarias, en los mismos resultados.',
    'f2.alt': 'Auditoría de perfil con Place ID, CID, coordenadas y lista de perfil completo',
    'f2.title': 'Auditoría de perfil en un clic',
    'f2.body':
      'Place ID, CID, coordenadas y una lista de perfil completo, listos para copiar. Las auditorías de reseñas y publicaciones cargan todo lo que tiene la página.',
    'f3.alt': 'Teleport: resultados de Google Maps vistos desde otro punto del mapa',
    'f3.title': 'Teleport',
    'f3.body':
      'Mira en qué posición aparece un negocio desde cualquier punto del mapa, sin moverte de tu escritorio.',
    'f4.alt': 'Mapa de calor de Geogrid con las posiciones alrededor de un negocio',
    'f4.title': 'Mapa de calor de Geogrid',
    'f4.body':
      'Posiciones de hasta cinco palabras clave en una cuadrícula, como mapa de calor: ve exactamente dónde ganas y dónde dominan tus competidores.',
    'f5.alt': 'Local Scan alineando a los competidores y las categorías que te faltan',
    'f5.title': 'Local Scan',
    'f5.body':
      'Alinea a todos los competidores de la lista y señala las categorías que te faltan. La IA escribe respuestas, publicaciones y correcciones con tu propia clave de OpenAI o Anthropic.',
    'tag.nokey': 'No necesita clave',
    'tag.dfs': 'Clave de DataForSEO · unos US$ 0,002 por punto',
    'tag.dfsai': 'Clave de DataForSEO / de IA',
    'keys.eyebrow': 'Gratis, con tus claves',
    'keys.title': 'Sin intermediarios. Pagas a los proveedores solo lo que usas.',
    'keys.body':
      'Categorías, auditoría de perfil, reseñas, publicaciones y Teleport funcionan sin ninguna clave. Los escaneos usan tu cuenta de DataForSEO; la IA usa tu clave de OpenAI o Anthropic. Las claves se cifran en tu navegador y van directo al proveedor: nunca a nosotros.',
    'keys.dfs': 'Geogrid, Local Scan y auditorías',
    'keys.dfsCta': 'Obtén tu clave de API de DataForSEO',
    'keys.ai': 'Respuestas, publicaciones y sugerencias con IA',
    'keys.ref':
      'El enlace de DataForSEO es un enlace de referido: ayuda a mantener el proyecto y no te cuesta nada extra.',
    'compare.eyebrow': 'Comparativa',
    'compare.title': 'Qué obtienes y cuánto cuesta',
    'compare.intro':
      'Según las páginas públicas de cada empresa, leídas el 28 de noviembre de 2026. Los precios cambian: revisa la página de la empresa antes de decidir. “No indicado” significa que sus páginas no lo dicen.',
    'compare.foot':
      'Los nombres son marcas de sus dueños; no tenemos relación con ninguno. ¿Ves algo incorrecto? <a href="' +
      REPO +
      '/issues/new?template=bug_report.yml">Avísanos en GitHub</a> y lo corregimos.',
    'cmp.feature': 'Función',
    'row.type': 'Tipo',
    'row.price': 'Plan de pago más barato',
    'row.free': 'Opción gratis',
    'row.geogrid': 'Seguimiento de posiciones en geogrid',
    'row.cats': 'Categorías de cualquier negocio',
    'row.profile': 'Auditoría de perfil',
    'row.reviews': 'Auditoría de reseñas',
    'row.posts': 'Auditoría de publicaciones',
    'row.scan': 'Escaneo de competidores',
    'row.teleport': 'Posición desde otra ubicación',
    'row.ai': 'Funciones de IA',
    'row.pdf': 'Informe en PDF',
    'row.byok': 'Usa tus propias claves de API',
    'st.yes': 'Sí',
    'st.partial': 'Parcial',
    'st.unknown': 'No indicado',
    'st.no': 'No figura',
    'cmp.type.ext': 'Extensión de Chrome',
    'cmp.type.web': 'App web',
    'cmp.price.us': 'Gratis',
    'cmp.price.lf': 'US$ 24,99/mes',
    'cmp.price.bl': 'US$ 41/mes o US$ 369/año',
    'cmp.price.ws': 'US$ 10/mes',
    'cmp.price.ge': 'US$ 30/mes o US$ 180/año por usuario',
    'cmp.price.ls': 'US$ 249 pago único; US$ 29/mes desde el 16/12/2026',
    'cmp.free.us':
      'Todo, siempre. Datos de escaneo a precio de costo con tu clave de DataForSEO (unos US$ 0,002 por punto)',
    'cmp.free.lf': '100 créditos gratis',
    'cmp.free.bl': 'Prueba de 14 días',
    'cmp.free.ws': '200 créditos gratis',
    'cmp.free.ge': 'Plan gratis, 5 usos al mes',
    'cmp.free.ls': 'Ninguna (reembolso en 14 días)',
    'cmp.note.ownkey': 'Con tu clave',
    'cmp.note.catsReport': 'Solo dentro de informes y auditorías, no en la lista de Maps',
    'cmp.note.catsUs': 'La principal y todas las secundarias, en la misma lista de Maps',
    'cmp.note.print': 'Guardar como PDF desde la ventana de impresión',
    'install.eyebrow': 'Instalación',
    'install.title': 'Instálala en cuatro pasos',
    'install.why': 'Mientras no esté en Chrome Web Store, puedes instalarla directo desde GitHub.',
    'install.s1':
      'Descarga <a href="' +
      REPO +
      '/releases/latest">la versión más reciente</a> (el archivo <code>.zip</code>) y descomprímelo.',
    'install.s2': 'Abre <code>chrome://extensions</code> en Chrome.',
    'install.s3': 'Activa el <strong>Modo de desarrollador</strong> (arriba a la derecha).',
    'install.s4':
      'Haz clic en <strong>Cargar descomprimida</strong> y elige la carpeta descomprimida. Luego abre Google Maps.',
    'contribute.eyebrow': 'Hecha a la vista',
    'contribute.title': 'Ayuda a mejorarla',
    'c1.title': 'Código en GitHub',
    'c1.body':
      'Lee el código, haz un fork y envía un pull request. Cada cambio se revisa antes de publicarse.',
    'c2.title': 'Sugiere una idea',
    'c2.body': 'Pide una función o una actualización, o reporta un error. No hace falta programar.',
    'c3.title': 'Invítame un café ☕',
    'c3.body': 'La extensión es gratis. Un café la mantiene en marcha.',
    'footer.license':
      'Código fuente disponible bajo <a href="' +
      REPO +
      '/blob/main/LICENSE">MIT + Commons Clause</a>: libre para usar, modificar y compartir; no se permite venderla.',
    'footer.google':
      'Sin afiliación, respaldo ni patrocinio de Google LLC. Google y Google Maps son marcas registradas de Google LLC.',
    'footer.privacy': 'Política de privacidad',
  };

  var DICTS = { 'pt-BR': pt, es: es };
  var SUPPORTED = ['en', 'pt-BR', 'es'];
  var STORE_KEY = 'gmb-lsg-lang';

  function pick(raw) {
    var l = String(raw || '').toLowerCase();
    if (l.indexOf('pt') === 0) return 'pt-BR';
    if (l.indexOf('es') === 0) return 'es';
    if (l.indexOf('en') === 0) return 'en';
    return null;
  }

  function readStored() {
    try {
      return localStorage.getItem(STORE_KEY);
    } catch (e) {
      return null;
    }
  }
  function writeStored(v) {
    try {
      localStorage.setItem(STORE_KEY, v);
    } catch (e) {
      /* private mode: the choice just isn't remembered */
    }
  }

  function initialLang() {
    var q = pick(new URLSearchParams(location.search).get('lang'));
    if (q) return q;
    var s = pick(readStored());
    if (s) return s;
    var langs =
      navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language];
    for (var i = 0; i < langs.length; i++) {
      var p = pick(langs[i]);
      if (p) return p;
    }
    return 'en';
  }

  // English originals, captured once so switching back needs no third dictionary.
  var originals = new Map();
  function remember(el, slot, value) {
    var k = el;
    if (!originals.has(k)) originals.set(k, {});
    var o = originals.get(k);
    if (!(slot in o)) o[slot] = value;
    return o[slot];
  }

  function apply(lang) {
    var dict = DICTS[lang] || null;
    document.documentElement.lang = lang;

    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var en = remember(el, 'text', el.textContent);
      var v = dict && dict[el.getAttribute('data-i18n')];
      el.textContent = v || en;
    });
    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      var en = remember(el, 'html', el.innerHTML);
      var v = dict && dict[el.getAttribute('data-i18n-html')];
      el.innerHTML = v || en;
    });
    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.getAttribute('data-i18n-attr')
        .split(';')
        .forEach(function (pair) {
          var parts = pair.split(':');
          var attr = parts[0].trim();
          var key = (parts[1] || '').trim();
          var en = remember(el, 'attr:' + attr, el.getAttribute(attr));
          var v = dict && dict[key];
          el.setAttribute(attr, v || en);
        });
    });

    var sel = document.getElementById('lang');
    if (sel) sel.value = lang;
  }

  function applyStore() {
    var store = document.getElementById('cta-store');
    var zip = document.getElementById('cta-zip');
    var soon = document.getElementById('store-soon');
    if (CWS_URL) {
      document.documentElement.setAttribute('data-store', 'live');
      if (store) {
        store.href = CWS_URL;
        store.hidden = false;
      }
      if (zip) zip.hidden = true;
      if (soon) soon.hidden = true;
    }
  }

  var lang = initialLang();
  if (SUPPORTED.indexOf(lang) === -1) lang = 'en';
  apply(lang);
  applyStore();

  var sel = document.getElementById('lang');
  if (sel) {
    sel.addEventListener('change', function () {
      var next = pick(sel.value) || 'en';
      writeStored(next);
      apply(next);
      var url = new URL(location.href);
      url.searchParams.set('lang', next);
      history.replaceState(null, '', url);
    });
  }
})();
