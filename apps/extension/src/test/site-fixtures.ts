/** Synthetic HTML pages for the Website Audit tests. No real business or site. */

export const PROFILE = {
  name: 'Padaria Lua Nova',
  address: 'Av. Paulista, 1000 - Bela Vista, São Paulo - SP, 01310-100, Brazil',
  phone: '+55 11 3333-4444',
  primaryCategory: 'Bakery',
  city: 'São Paulo',
  neighborhood: 'Bela Vista',
} as const;

export const US_PROFILE = {
  name: 'Acme Plumbing LLC',
  address: '123 N Main St, Suite 4, Springfield, IL 62701, USA',
  phone: '(217) 555-0142',
  primaryCategory: 'Plumber',
  city: 'Springfield',
} as const;

const JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', name: 'Padaria Lua Nova', url: 'https://www.padarialuanova.example/' },
    {
      '@type': 'Bakery',
      name: 'Padaria Lua Nova',
      telephone: '(11) 3333-4444',
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'Avenida Paulista, 1000',
        addressLocality: 'São Paulo',
        addressRegion: 'SP',
        postalCode: '01310-100',
      },
      openingHoursSpecification: [
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['Monday', 'Tuesday'],
          opens: '07:00',
          closes: '19:00',
        },
      ],
      openingHours: 'Sa-Su 08:00-14:00',
    },
  ],
};

/** A home page that does everything right. */
export const GOOD_HOME = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Padaria Lua Nova | Bakery em S&atilde;o Paulo - Bela Vista</title>
  <meta name="description" content="Bakery artesanal em São Paulo: pães de fermentação natural, doces e café na Bela Vista. Aberta todos os dias.">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta property="og:site_name" content="Padaria Lua Nova">
  <link rel="canonical" href="https://www.padarialuanova.example/">
  <style>.hidden { display: none } h1 { color: red }</style>
  <script>var tracked = "<h1>Not a heading</h1> +55 11 9999-0000";</script>
  <script type="application/ld+json">${JSON.stringify(JSON_LD)}</script>
</head>
<body>
  <!-- <h1>Commented heading</h1> -->
  <header><a href="/">Home</a> <a href="/contato">Contato</a> <a href="/sobre-nos">Sobre</a> <a href="/cardapio.pdf">Cardápio</a></header>
  <h1>Padaria Lua Nova</h1>
  <h2>Pães frescos na Bela Vista</h2>
  <p>A melhor bakery de São Paulo desde 1999.</p>
  <img src="/pao.jpg" alt="Pão de fermentação natural">
  <img src="/pixel.gif" width="1" height="1">
  <footer>
    <address>Avenida Paulista, 1000 &ndash; Bela Vista, S&atilde;o Paulo/SP &middot; CEP 01310-100</address>
    <a href="tel:+551133334444">(11) 3333-4444</a>
    <a href="https://www.instagram.com/padarialuanova">Instagram</a>
    <a href="https://www.facebook.com/padarialuanova">Facebook</a>
    <iframe src="https://www.google.com/maps/embed?pb=synthetic"></iframe>
  </footer>
</body>
</html>`;

/** A home page with most things wrong: no NAP, no schema, noindex, two H1, no viewport. */
export const BAD_HOME = `<html>
<head>
  <title>Home</title>
  <meta name="robots" content="NOINDEX, nofollow">
</head>
<body>
  <h1>Welcome</h1>
  <h1>Our products</h1>
  <p>We bake things. Call us any time.</p>
  <img src="a.jpg"><img src="b.jpg" alt="">
  <a href="javascript:void(0)">Menu</a>
</body>
</html>`;

/** Name partly there, a different phone (call tracking), address only as street name. */
export const PARTIAL_HOME = `<html lang="en">
<head>
  <title>Acme Drain Experts in Springfield</title>
  <meta name="description" content="Drain cleaning and repairs.">
  <meta name="viewport" content="width=device-width">
  <script type="application/ld+json">{"@type":"Organization","name":"Acme Group","telephone":"+1 800 555 0199"}</script>
  <script type="application/ld+json">{ this is not json }</script>
</head>
<body>
  <h1>Acme, your local experts</h1>
  <p>Find us on Main Street in Springfield.</p>
  <a href="tel:18005550199">Call 1-800-555-0199</a>
</body>
</html>`;

export const US_GOOD_HOME = `<html lang="en">
<head>
  <title>Acme Plumbing | Plumber in Springfield, IL</title>
  <meta name="description" content="Licensed plumber in Springfield for repairs, drains and water heaters. Same-day visits, upfront prices, call now.">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="canonical" href="https://acmeplumbing.example/">
</head>
<body>
  <h1>Plumbers Springfield trusts</h1>
  <p>Visit Acme Plumbing at 123 North Main Street, Ste 4, Springfield, Illinois 62701.</p>
  <p>Phone: 217.555.0142</p>
  <a href="https://maps.app.goo.gl/synthetic">Directions</a>
</body>
</html>`;

export const CONTACT_PAGE = `<html><head><title>Contato</title></head>
<body><h1>Fale conosco</h1><p>Rua Augusta, 50. Telefone (11) 3333-4444.</p></body></html>`;
