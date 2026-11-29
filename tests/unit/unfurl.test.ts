import { describe, expect, it } from 'vitest';
import { UnfurlError, unfurl } from '../../src/lib/unfurl';

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function fakeFetch(routes: Record<string, Handler | Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes[url];
    if (!route) throw new Error(`unexpected fetch: ${url}`);
    return typeof route === 'function' ? route(url, init) : route.clone();
  }) as typeof fetch;
  return { fn, calls };
}

const htmlResponse = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
const json = (data: unknown) =>
  new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });
const hangs: Handler = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

const SPOTIFY = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc';
const SPOTIFY_OEMBED =
  'https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
const ytOembed = (id: string) =>
  'https://www.youtube.com/oembed?url=' +
  encodeURIComponent(`https://www.youtube.com/watch?v=${id}`) +
  '&format=json';

describe('unfurl: input validation', () => {
  it('rejects an invalid url', async () => {
    const { fn, calls } = fakeFetch({});
    await expect(unfurl('not a url', fn)).rejects.toMatchObject({ code: 'invalid-url' });
    await expect(unfurl('javascript:alert(1)', fn)).rejects.toBeInstanceOf(UnfurlError);
    expect(calls).toHaveLength(0);
  });

  it('rejects a private host without fetching', async () => {
    const { fn, calls } = fakeFetch({});
    await expect(unfurl('http://192.168.1.1/x', fn)).rejects.toMatchObject({ code: 'private-host' });
    await expect(unfurl('http://localhost:3000/', fn)).rejects.toMatchObject({ code: 'private-host' });
    expect(calls).toHaveLength(0);
  });
});

describe('unfurl: spotify', () => {
  it('uses the oEmbed title and builds the embed url', async () => {
    const { fn, calls } = fakeFetch({
      [SPOTIFY_OEMBED]: json({ title: 'Nights', thumbnail_url: 'https://i.scdn.co/image/abc' }),
    });
    const r = await unfurl(SPOTIFY, fn);
    expect(r).toMatchObject({
      kind: 'spotify',
      suggestedCategory: 'musica',
      title: 'Nights',
      subtitle: 'Spotify · Brano',
      extra: '',
      imageUrl: 'https://i.scdn.co/image/abc',
      spotifyEmbedUrl: 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC?utm_source=generator&theme=0',
      youtubeId: null,
      domain: 'open.spotify.com',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].init?.redirect).toBe('manual');
  });

  it('drops a non-https thumbnail', async () => {
    const { fn } = fakeFetch({ [SPOTIFY_OEMBED]: json({ title: 'Nights', thumbnail_url: 'http://i.scdn.co/a' }) });
    expect((await unfurl(SPOTIFY, fn)).imageUrl).toBeNull();
  });

  it('still returns the embed url and category when oEmbed fails', async () => {
    const { fn } = fakeFetch({ [SPOTIFY_OEMBED]: new Response('nope', { status: 500 }) });
    const r = await unfurl(SPOTIFY, fn);
    expect(r).toMatchObject({
      kind: 'spotify',
      suggestedCategory: 'musica',
      title: '',
      imageUrl: null,
      domain: 'open.spotify.com',
    });
    expect(r.spotifyEmbedUrl).toContain('/embed/track/4uLU6hMCjMI75M1A2tKUQC');
  });

  it('does not follow redirects from the oEmbed endpoint', async () => {
    const { fn, calls } = fakeFetch({ [SPOTIFY_OEMBED]: redirect('http://169.254.169.254/') });
    const r = await unfurl(SPOTIFY, fn);
    expect(r.title).toBe('');
    expect(calls).toHaveLength(1);
  });
});

describe('unfurl: youtube', () => {
  const ID = 'dQw4w9WgXcQ';

  it('suggests film when the url mentions a trailer, and builds the thumbnail', async () => {
    const { fn } = fakeFetch({ [ytOembed(ID)]: json({ title: 'Some video', author_name: 'A24' }) });
    const r = await unfurl(`https://www.youtube.com/watch?v=${ID}&t=trailer`, fn);
    expect(r).toMatchObject({
      kind: 'youtube',
      suggestedCategory: 'film',
      title: 'Some video',
      subtitle: 'A24',
      imageUrl: `https://img.youtube.com/vi/${ID}/hqdefault.jpg`,
      youtubeId: ID,
      spotifyEmbedUrl: null,
      domain: 'youtube.com',
    });
  });

  it('suggests film from the title and musica otherwise', async () => {
    const a = fakeFetch({ [ytOembed(ID)]: json({ title: 'Official Trailer', author_name: 'X' }) });
    expect((await unfurl(`https://youtu.be/${ID}`, a.fn)).suggestedCategory).toBe('film');
    const b = fakeFetch({ [ytOembed(ID)]: json({ title: 'Nights', author_name: 'Frank' }) });
    expect((await unfurl(`https://youtu.be/${ID}`, b.fn)).suggestedCategory).toBe('musica');
  });

  it('still returns the thumbnail when oEmbed fails', async () => {
    const { fn } = fakeFetch({ [ytOembed(ID)]: new Response('x', { status: 404 }) });
    const r = await unfurl(`https://youtu.be/${ID}`, fn);
    expect(r).toMatchObject({
      kind: 'youtube',
      title: '',
      subtitle: '',
      imageUrl: `https://img.youtube.com/vi/${ID}/hqdefault.jpg`,
      youtubeId: ID,
    });
  });
});

describe('unfurl: article', () => {
  const PAGE = 'https://www.example.com/post';

  it('takes og values and strips www from the domain', async () => {
    const { fn, calls } = fakeFetch({
      [PAGE]: htmlResponse(`<html><head>
        <meta property="og:title" content="Il titolo &amp; basta">
        <meta property="og:site_name" content="Example Mag">
        <meta property="og:description" content="Una descrizione breve.">
        <meta property="og:image" content="https://cdn.example.com/a.jpg">
      </head></html>`),
    });
    const r = await unfurl(PAGE, fn);
    expect(r).toEqual({
      kind: 'article',
      suggestedCategory: 'articoli',
      title: 'Il titolo & basta',
      subtitle: 'Example Mag',
      extra: '“Una descrizione breve.”',
      imageUrl: 'https://cdn.example.com/a.jpg',
      spotifyEmbedUrl: null,
      youtubeId: null,
      domain: 'example.com',
    });
    const init = calls[0].init!;
    expect(init.redirect).toBe('manual');
    expect(init.credentials).toBe('omit');
    const headers = new Headers(init.headers);
    expect(headers.get('user-agent')).toBe('Mozilla/5.0 (compatible; GardenMoodBot/1.0)');
    expect(headers.get('accept')).toBe('text/html,application/xhtml+xml');
    expect(headers.get('cookie')).toBeNull();
    expect(init.signal).toBeDefined();
  });

  it('degrades to an empty result when the server never answers', async () => {
    const { fn } = fakeFetch({ [PAGE]: hangs });
    const started = Date.now();
    const r = await unfurl(PAGE, fn, 40);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(r).toMatchObject({ kind: 'article', title: '', extra: '', imageUrl: null, domain: 'example.com' });
  });

  it('degrades when fetch throws', async () => {
    const { fn } = fakeFetch({ [PAGE]: () => Promise.reject(new TypeError('boom')) });
    expect(await unfurl(PAGE, fn)).toMatchObject({ title: '', domain: 'example.com' });
  });

  it('falls back to the domain as subtitle and to <title> for the title', async () => {
    const { fn } = fakeFetch({
      [PAGE]: htmlResponse('<html><head><TITLE>\n  Ciao   &amp; mondo \n</TITLE></head></html>'),
    });
    const r = await unfurl(PAGE, fn);
    expect(r.title).toBe('Ciao & mondo');
    expect(r.subtitle).toBe('example.com');
    expect(r.extra).toBe('');
  });

  it('bounds the <title> fallback to 300 chars', async () => {
    const { fn } = fakeFetch({ [PAGE]: htmlResponse(`<title>${'a'.repeat(5000)}</title>`) });
    expect((await unfurl(PAGE, fn)).title).toHaveLength(300);
  });

  it('copes with an unterminated <title>', async () => {
    const { fn } = fakeFetch({ [PAGE]: htmlResponse(`<title>${'b '.repeat(50000)}`) });
    expect((await unfurl(PAGE, fn)).title.length).toBeLessThanOrEqual(300);
  });

  it('truncates the description to 130 chars, code-point safe, with an ellipsis', async () => {
    const desc = '😀'.repeat(200);
    const { fn } = fakeFetch({
      [PAGE]: htmlResponse(`<meta property="og:description" content="${desc}">`),
    });
    const r = await unfurl(PAGE, fn);
    expect(r.extra).toBe(`“${'😀'.repeat(130)}…”`);
    expect(Array.from(r.extra).length).toBeLessThanOrEqual(200);
  });

  it('does not add an ellipsis when the description fits', async () => {
    const desc = 'x'.repeat(130);
    const { fn } = fakeFetch({ [PAGE]: htmlResponse(`<meta property="og:description" content="${desc}">`) });
    expect((await unfurl(PAGE, fn)).extra).toBe(`“${desc}”`);
  });

  it('never returns more than 300 chars for title/subtitle', async () => {
    const long = 'z'.repeat(1000);
    const { fn } = fakeFetch({
      [PAGE]: htmlResponse(`<meta property="og:title" content="${long}"><meta property="og:site_name" content="${long}">`),
    });
    const r = await unfurl(PAGE, fn);
    expect(r.title).toHaveLength(300);
    expect(r.subtitle).toHaveLength(300);
  });

  it('does not escape untrusted text', async () => {
    const { fn } = fakeFetch({
      [PAGE]: htmlResponse('<meta property="og:title" content="&lt;script&gt;x&lt;/script&gt;">'),
    });
    expect((await unfurl(PAGE, fn)).title).toBe('<script>x</script>');
  });

  it('resolves a relative og:image against the final url and drops non-https images', async () => {
    const rel = fakeFetch({ [PAGE]: htmlResponse('<meta property="og:image" content="/img/cover.png">') });
    expect((await unfurl(PAGE, rel.fn)).imageUrl).toBe('https://www.example.com/img/cover.png');

    const http = fakeFetch({ [PAGE]: htmlResponse('<meta property="og:image" content="http://cdn.example.com/a.png">') });
    expect((await unfurl(PAGE, http.fn)).imageUrl).toBeNull();

    const js = fakeFetch({ [PAGE]: htmlResponse('<meta property="og:image" content="javascript:alert(1)">') });
    expect((await unfurl(PAGE, js.fn)).imageUrl).toBeNull();

    const data = fakeFetch({ [PAGE]: htmlResponse('<meta property="og:image" content="data:image/png;base64,AAAA">') });
    expect((await unfurl(PAGE, data.fn)).imageUrl).toBeNull();
  });

  it('does not parse non-HTML content types', async () => {
    const { fn } = fakeFetch({
      [PAGE]: new Response('<meta property="og:title" content="Nope">', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    });
    const r = await unfurl(PAGE, fn);
    expect(r.title).toBe('');
    expect(r.domain).toBe('example.com');
  });

  it('accepts application/xhtml+xml', async () => {
    const { fn } = fakeFetch({
      [PAGE]: new Response('<meta property="og:title" content="Xhtml">', {
        status: 200,
        headers: { 'content-type': 'application/xhtml+xml' },
      }),
    });
    expect((await unfurl(PAGE, fn)).title).toBe('Xhtml');
  });

  it('degrades on a non-2xx status', async () => {
    const { fn } = fakeFetch({
      [PAGE]: new Response('<meta property="og:title" content="Err">', {
        status: 404,
        headers: { 'content-type': 'text/html' },
      }),
    });
    expect((await unfurl(PAGE, fn)).title).toBe('');
  });

  describe('redirects', () => {
    it('never fetches a redirect target that points at a private address', async () => {
      for (const target of [
        'http://169.254.169.254/latest/meta-data/',
        'http://127.0.0.1:8080/admin',
        'http://localhost/',
        'http://[::1]/',
        'http://10.0.0.5/',
        'ftp://example.org/x',
        'javascript:alert(1)',
      ]) {
        const { fn, calls } = fakeFetch({ [PAGE]: redirect(target) });
        const r = await unfurl(PAGE, fn);
        expect(calls.map((c) => c.url)).toEqual([PAGE]);
        expect(r).toMatchObject({ kind: 'article', title: '', extra: '', imageUrl: null, domain: 'example.com' });
      }
    });

    it('re-validates every hop, not only the first', async () => {
      const { fn, calls } = fakeFetch({
        [PAGE]: redirect('https://b.example.org/1'),
        'https://b.example.org/1': redirect('http://192.168.0.1/secret'),
      });
      const r = await unfurl(PAGE, fn);
      expect(calls.map((c) => c.url)).toEqual([PAGE, 'https://b.example.org/1']);
      expect(r.title).toBe('');
    });

    it('follows a redirect to a public https host and reports the final domain', async () => {
      const { fn, calls } = fakeFetch({
        [PAGE]: redirect('https://blog.other.net/final'),
        'https://blog.other.net/final': htmlResponse('<meta property="og:title" content="Arrivato"><meta property="og:image" content="/c.png">'),
      });
      const r = await unfurl(PAGE, fn);
      expect(calls.map((c) => c.url)).toEqual([PAGE, 'https://blog.other.net/final']);
      expect(calls.every((c) => c.init?.redirect === 'manual')).toBe(true);
      expect(r.title).toBe('Arrivato');
      expect(r.domain).toBe('blog.other.net');
      expect(r.imageUrl).toBe('https://blog.other.net/c.png');
    });

    it('resolves a relative Location against the current url', async () => {
      const { fn, calls } = fakeFetch({
        [PAGE]: redirect('/moved'),
        'https://www.example.com/moved': htmlResponse('<meta property="og:title" content="Moved">'),
      });
      expect((await unfurl(PAGE, fn)).title).toBe('Moved');
      expect(calls[1].url).toBe('https://www.example.com/moved');
    });

    it('allows 3 redirects but degrades after more', async () => {
      const ok = fakeFetch({
        [PAGE]: redirect('https://h1.example.org/'),
        'https://h1.example.org/': redirect('https://h2.example.org/'),
        'https://h2.example.org/': redirect('https://h3.example.org/'),
        'https://h3.example.org/': htmlResponse('<meta property="og:title" content="Tre">'),
      });
      expect((await unfurl(PAGE, ok.fn)).title).toBe('Tre');

      const tooMany = fakeFetch({
        [PAGE]: redirect('https://h1.example.org/'),
        'https://h1.example.org/': redirect('https://h2.example.org/'),
        'https://h2.example.org/': redirect('https://h3.example.org/'),
        'https://h3.example.org/': redirect('https://h4.example.org/'),
        'https://h4.example.org/': htmlResponse('<meta property="og:title" content="Quattro">'),
      });
      const r = await unfurl(PAGE, tooMany.fn);
      expect(tooMany.calls.map((c) => c.url)).not.toContain('https://h4.example.org/');
      expect(r.title).toBe('');
      expect(r.domain).toBe('example.com');
    });

    it('degrades on a redirect without Location', async () => {
      const { fn } = fakeFetch({ [PAGE]: new Response(null, { status: 302 }) });
      expect((await unfurl(PAGE, fn)).title).toBe('');
    });

    it('shares one deadline across hops', async () => {
      const { fn } = fakeFetch({
        [PAGE]: redirect('https://slow.example.org/'),
        'https://slow.example.org/': hangs,
      });
      const r = await unfurl(PAGE, fn, 40);
      expect(r.title).toBe('');
    });
  });

  it('reads at most 512KB and cancels the stream', async () => {
    const CHUNK = 16 * 1024;
    const CAP = 512 * 1024;
    let pulled = 0;
    let cancelled = false;
    const head = new TextEncoder().encode('<html><head><meta property="og:title" content="Grande"></head>');
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled === 0) {
          const first = new Uint8Array(CHUNK);
          first.fill(32);
          first.set(head);
          controller.enqueue(first);
          pulled += CHUNK;
          return;
        }
        if (pulled >= 10 * 1024 * 1024) return controller.close();
        controller.enqueue(new Uint8Array(CHUNK).fill(32));
        pulled += CHUNK;
      },
      cancel() {
        cancelled = true;
      },
    });
    const { fn } = fakeFetch({
      [PAGE]: () => new Response(stream, { status: 200, headers: { 'content-type': 'text/html' } }),
    });
    const r = await unfurl(PAGE, fn);
    expect(r.title).toBe('Grande');
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(CAP + 4 * CHUNK);
  });
});

describe('unfurl: films and books from structured data', () => {
  const page = (ld: string, head = '') =>
    htmlResponse(`<html><head>${head}</head><body><script type="application/ld+json">${ld}</script></body></html>`);

  const FILM_URL = 'https://letterboxd.com/film/superbad/';
  const POSTER = 'https://a.ltrbxd.com/resized/film-poster/4/7/7/7/6/47776-superbad-0-600-0-900-crop.jpg?v=b43686efcb';
  const BACKDROP = 'https://a.ltrbxd.com/resized/sm/upload/ba/l2/7b/a5/superbad-1200-1200-675-675-crop-000000.jpg';
  const filmLd = `/* <![CDATA[ */ ${JSON.stringify({
    '@context': 'http://schema.org',
    '@type': 'Movie',
    name: 'Superbad',
    image: POSTER,
    director: [{ '@type': 'Person', name: 'Greg Mottola' }],
  })} /* ]]> */`;
  const filmHead = `<meta property="og:type" content="video.movie"><meta property="og:title" content="Superbad (2007)"><meta property="og:image" content="${BACKDROP}">`;

  it('turns a Movie page into a film post with the vertical poster, director and year', async () => {
    const { fn } = fakeFetch({ [FILM_URL]: page(filmLd, filmHead) });
    const r = await unfurl(FILM_URL, fn);
    expect(r).toMatchObject({
      kind: 'article',
      suggestedCategory: 'film',
      title: 'Superbad',
      subtitle: 'Greg Mottola · 2007',
      extra: '',
      imageUrl: POSTER,
      domain: 'letterboxd.com',
    });
  });

  it('turns a Book page into a libri post with authors and the cover', async () => {
    const url = 'https://www.goodreads.com/book/show/35148869';
    const ld = JSON.stringify({
      '@type': 'Book',
      name: 'Lezioni di meraviglia',
      author: [
        { '@type': 'Person', name: 'Andrea Colamedici' },
        { '@type': 'Person', name: 'Maura Gancitano' },
      ],
      image: 'https://m.media-amazon.com/images/S/x/35148869.jpg',
    });
    const { fn } = fakeFetch({ [url]: page(ld, '<meta property="og:type" content="books.book">') });
    const r = await unfurl(url, fn);
    expect(r).toMatchObject({
      suggestedCategory: 'libri',
      title: 'Lezioni di meraviglia',
      subtitle: 'Andrea Colamedici, Maura Gancitano',
      extra: '',
      imageUrl: 'https://m.media-amazon.com/images/S/x/35148869.jpg',
      domain: 'goodreads.com',
    });
  });

  it('accepts a plain-string author, a @graph wrapper and an array @type', async () => {
    const url = 'https://shop.example/libro';
    const ld = JSON.stringify({
      '@graph': [{ '@type': 'WebSite', name: 'Shop' }, { '@type': ['Product', 'Book'], name: 'Il piacere', author: "Gabriele D'Annunzio" }],
    });
    const { fn } = fakeFetch({ [url]: page(ld) });
    const r = await unfurl(url, fn);
    expect(r).toMatchObject({ suggestedCategory: 'libri', title: 'Il piacere', subtitle: "Gabriele D'Annunzio" });
  });

  it('lists at most three names and leaves the year out when unknown', async () => {
    const url = 'https://film.example/x';
    const ld = JSON.stringify({ '@type': 'Movie', name: 'Film', director: ['A', 'B', 'C', 'D'] });
    const { fn } = fakeFetch({ [url]: page(ld) });
    expect((await unfurl(url, fn)).subtitle).toBe('A, B, C');
  });

  it('takes the year from datePublished when the title has none', async () => {
    const url = 'https://film.example/y';
    const ld = JSON.stringify({ '@type': 'Movie', name: 'Film', director: { name: 'Dir' }, datePublished: '2014-03-07' });
    const { fn } = fakeFetch({ [url]: page(ld) });
    expect((await unfurl(url, fn)).subtitle).toBe('Dir · 2014');
  });

  it('drops a non-https ld image and falls back to an https og:image, else null', async () => {
    const url = 'https://film.example/z';
    const ld = JSON.stringify({ '@type': 'Movie', name: 'Film', image: 'http://cdn.example/p.jpg' });
    const withOg = fakeFetch({ [url]: page(ld, '<meta property="og:image" content="https://cdn.example/og.jpg">') });
    expect((await unfurl(url, withOg.fn)).imageUrl).toBe('https://cdn.example/og.jpg');
    const without = fakeFetch({ [url]: page(ld) });
    expect((await unfurl(url, without.fn)).imageUrl).toBeNull();
  });

  it('ignores malformed JSON-LD and non Movie/Book types: the page stays an article', async () => {
    const url = 'https://blog.example/post';
    const bad = fakeFetch({ [url]: page('{ not json', '<meta property="og:title" content="Un articolo">') });
    expect(await unfurl(url, bad.fn)).toMatchObject({ suggestedCategory: 'articoli', title: 'Un articolo' });
    const other = fakeFetch({ [url]: page(JSON.stringify({ '@type': 'Article', name: 'X' }), '<meta property="og:title" content="Un articolo">') });
    expect(await unfurl(url, other.fn)).toMatchObject({ suggestedCategory: 'articoli', title: 'Un articolo' });
  });

  it('ignores an oversized JSON-LD block', async () => {
    const url = 'https://big.example/x';
    const ld = JSON.stringify({ '@type': 'Movie', name: 'Film', junk: 'x'.repeat(70 * 1024) });
    // A fresh Response per call: cloning a body this large can stall Node's tee().
    const { fn } = fakeFetch({ [url]: () => page(ld, '<meta property="og:title" content="Fallback">') });
    expect(await unfurl(url, fn)).toMatchObject({ suggestedCategory: 'articoli', title: 'Fallback' });
  });

  it('stays fast on pathological script markup', async () => {
    const url = 'https://evil.example/x';
    const body = '<script>'.repeat(15_000) + '/*'.repeat(20_000);
    const { fn } = fakeFetch({ [url]: () => htmlResponse(body) });
    const started = Date.now();
    await unfurl(url, fn);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('caps title and subtitle at 300 chars', async () => {
    const url = 'https://film.example/long';
    const ld = JSON.stringify({ '@type': 'Movie', name: 'T'.repeat(500), director: 'D'.repeat(500) });
    const { fn } = fakeFetch({ [url]: page(ld) });
    const r = await unfurl(url, fn);
    expect(r.title.length).toBeLessThanOrEqual(300);
    expect(r.subtitle.length).toBeLessThanOrEqual(300);
  });
});

