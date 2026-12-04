const fs = require('fs');

const TARGET = '/app/src/processing/services/instagram.js';

function patchInstagram(filePath = TARGET) {
  let src = fs.readFileSync(filePath, 'utf8');

  if (src.includes('__SINDY_IG_VIDEO_PATCH__')) {
    console.log('[patch-cobalt] Instagram patch already applied.');
    return;
  }

  // 1. Fix missing opening quote in Sec-Ch-Ua header
  src = src.replace(
    `"Sec-Ch-Ua": 'Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99',`,
    `"Sec-Ch-Ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99',`
  );

  // 2. Make video_versions dimension comparison safe when width/height are undefined
  src = src.replace(
    /a\.width \* a\.height < b\.width \* b\.height \? b : a/g,
    '(a.width || 0) * (a.height || 0) < (b.width || 0) * (b.height || 0) ? b : a'
  );

  // 3. Inject requestWebPage helper right before requestGQL
  const anchorGql = '    async function requestGQL(id, cookie) {';
  if (!src.includes(anchorGql)) {
    throw new Error('Could not find requestGQL anchor in instagram.js');
  }

  const webPageHelper = `    // __SINDY_IG_VIDEO_PATCH__
    function findWebMediaInJson(node, id) {
        const matches = [];
        const stack = [node];
        while (stack.length) {
            const cur = stack.pop();
            if (!cur || typeof cur !== 'object') continue;
            if (Array.isArray(cur)) {
                for (let i = 0; i < cur.length; i++) stack.push(cur[i]);
                continue;
            }
            if (cur.if_not_gated_logged_out && typeof cur.if_not_gated_logged_out === 'object') {
                const candidate = cur.if_not_gated_logged_out;
                if (
                    (!candidate.code || candidate.code === id) &&
                    (candidate.video_versions?.length || candidate.carousel_media?.length || candidate.image_versions2?.candidates?.length)
                ) {
                    matches.push(candidate);
                }
            }
            if (cur.code === id && (cur.video_versions?.length || cur.carousel_media?.length || cur.image_versions2?.candidates?.length)) {
                matches.push(cur);
            }
            const keys = Object.keys(cur);
            for (let i = 0; i < keys.length; i++) stack.push(cur[keys[i]]);
        }
        const exactCode = matches.filter(m => m.code === id);
        const pool = exactCode.length ? exactCode : matches;
        return (
            pool.find(m => m.carousel_media?.length) ||
            pool.find(m => m.video_versions?.length) ||
            pool[0] ||
            null
        );
    }

    async function requestWebPage(id, cookie) {
        const urls = [
            \`https://www.instagram.com/p/\${id}/\`,
            \`https://www.instagram.com/reel/\${id}/\`
        ];
        for (const pageUrl of urls) {
            try {
                const req = await fetch(pageUrl, {
                    headers: {
                        ...embedHeaders,
                        ...(cookie ? { cookie } : {})
                    },
                    dispatcher
                });
                if (!req.ok) continue;
                if (req.url && req.url.includes('/accounts/login')) continue;
                const html = await req.text();
                if (!html) continue;

                const scripts = html.matchAll(/<script[^>]*type="application\\/json"[^>]*>([\\s\\S]*?)<\\/script>/g);
                for (const match of scripts) {
                    const raw = match[1];
                    if (
                        !raw.includes('video_versions') &&
                        !raw.includes('carousel_media') &&
                        !raw.includes('image_versions2')
                    ) {
                        continue;
                    }
                    try {
                        const parsed = JSON.parse(raw);
                        const media = findWebMediaInJson(parsed, id);
                        if (media) return media;
                    } catch {}
                }
            } catch {}
        }
        return null;
    }

`;

  src = src.replace(anchorGql, webPageHelper + anchorGql);

  // 4. Replace getPost block so incomplete video embeds do not stop fallback extraction
  const getPostRegex = /    async function getPost\(id, alwaysProxy\) \{[\s\S]*?\n    async function usernameToId/;
  if (!getPostRegex.test(src)) {
    throw new Error('Could not find getPost block in instagram.js');
  }

  const patchedGetPost = `    async function getPost(id, alwaysProxy) {
        const isIncompleteEmbed = (candidate) => {
            const sm = candidate?.gql_data?.shortcode_media || candidate?.gql_data?.xdt_shortcode_media;
            if (!sm) return false;
            if ((sm.is_video || sm.__typename === 'GraphVideo') && !sm.video_url) return true;
            if (sm.edge_sidecar_to_children?.edges?.some(e => e?.node?.is_video && !e?.node?.video_url)) {
                return true;
            }
            return false;
        };

        const hasData = (candidate) => {
            if (!candidate) return false;
            if ('gql_data' in candidate) {
                const sm = candidate.gql_data?.shortcode_media || candidate.gql_data?.xdt_shortcode_media;
                if (!sm) return false;
                return !isIncompleteEmbed(candidate);
            }
            return Boolean(
                candidate.video_versions?.length ||
                candidate.carousel_media?.length ||
                candidate.image_versions2?.candidates?.length
            );
        };

        let data, result, sawIncompleteEmbed = false;
        try {
            const cookie = getCookie('instagram');

            const bearer = getCookie('instagram_bearer');
            const token = bearer?.values()?.token;

            // get media_id for mobile api, three methods
            let media_id = await getMediaId(id);
            if (!media_id && token) media_id = await getMediaId(id, { token });
            if (!media_id && cookie) media_id = await getMediaId(id, { cookie });

            // mobile api (bearer)
            if (media_id && token) data = await requestMobileApi(media_id, { token });

            // mobile api (no cookie, cookie)
            if (media_id && !hasData(data)) data = await requestMobileApi(media_id);
            if (media_id && cookie && !hasData(data)) data = await requestMobileApi(media_id, { cookie });

            // html embed (no cookie, cookie)
            if (!hasData(data)) {
                const htmlCandidate = await requestHTML(id);
                if (hasData(htmlCandidate)) data = htmlCandidate;
                else if (isIncompleteEmbed(htmlCandidate)) sawIncompleteEmbed = true;
            }
            if (!hasData(data) && cookie) {
                const htmlCandidate = await requestHTML(id, cookie);
                if (hasData(htmlCandidate)) data = htmlCandidate;
                else if (isIncompleteEmbed(htmlCandidate)) sawIncompleteEmbed = true;
            }

            // full web page embedded JSON (handles Reels where /embed/captioned/ strips video_url)
            if (!hasData(data)) data = await requestWebPage(id);
            if (!hasData(data) && cookie) data = await requestWebPage(id, cookie);

            // web app graphql api (no cookie, cookie)
            if (!hasData(data)) data = await requestGQL(id);
            if (!hasData(data) && cookie) data = await requestGQL(id, cookie);
        } catch {}

        if (!hasData(data)) {
            const errCtx = await getErrorContext(id);
            if (sawIncompleteEmbed && errCtx?.error === 'fetch.empty') {
                return { error: 'fetch.fail' };
            }
            return errCtx;
        }

        if (data?.gql_data) {
            result = extractOldPost(data, id, alwaysProxy)
        } else {
            result = extractNewPost(data, id, alwaysProxy)
        }

        if (result) return result;
        return { error: "fetch.empty" }
    }

    async function usernameToId`;

  src = src.replace(getPostRegex, patchedGetPost);

  fs.writeFileSync(filePath, src, 'utf8');
  console.log('[patch-cobalt] Successfully patched', filePath);
}

if (require.main === module) {
  patchInstagram(process.argv[2] || TARGET);
}

module.exports = { patchInstagram };
