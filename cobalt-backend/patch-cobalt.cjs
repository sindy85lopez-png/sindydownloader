const fs = require('fs');

const DEFAULT_IG_PATH = '/app/src/processing/services/instagram.js';
const DEFAULT_MATCH_ACTION_PATH = '/app/src/processing/match-action.js';

function patchInstagram(filePath = DEFAULT_IG_PATH) {
  let src = fs.readFileSync(filePath, 'utf8');

  if (src.includes('__SINDY_IG_AUDIO_PATCH__')) {
    console.log('[patch-cobalt] Instagram audio patch already applied.');
    return;
  }

  // 1. Fix missing opening quote in Sec-Ch-Ua header
  src = src.replace(
    `"Sec-Ch-Ua": 'Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99',`,
    `"Sec-Ch-Ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99',`
  );

  // 2. Inject webpage + DASH audio helpers right before requestGQL
  const anchorGql = '    async function requestGQL(id, cookie) {';
  if (!src.includes(anchorGql)) {
    throw new Error('Could not find requestGQL anchor in instagram.js');
  }

  const helpersBlock = `    // __SINDY_IG_VIDEO_PATCH__
    // __SINDY_IG_AUDIO_PATCH__
    function decodeXmlEntities(str) {
        return String(str || '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");
    }

    function parseDashManifest(xml) {
        if (!xml || typeof xml !== 'string') return null;
        const videoReps = [];
        const audioReps = [];
        const sets = xml.matchAll(/<AdaptationSet\\b([^>]*)>([\\s\\S]*?)<\\/AdaptationSet>/gi);

        for (const setMatch of sets) {
            const setAttrs = setMatch[1] || '';
            const setBody = setMatch[2] || '';
            const isVideoSet = /contentType="video"/i.test(setAttrs) || /mimeType="video\\//i.test(setBody);
            const isAudioSet = /contentType="audio"/i.test(setAttrs) || /mimeType="audio\\//i.test(setBody);
            if (!isVideoSet && !isAudioSet) continue;

            const reps = setBody.matchAll(/<Representation\\b([^>]*)>([\\s\\S]*?)<\\/Representation>/gi);
            for (const repMatch of reps) {
                const attrs = repMatch[1] || '';
                const body = repMatch[2] || '';
                const baseMatch = body.match(/<BaseURL>([\\s\\S]*?)<\\/BaseURL>/i);
                if (!baseMatch) continue;
                const url = decodeXmlEntities(baseMatch[1].trim());
                if (!url) continue;

                const codecs = (attrs.match(/codecs="([^"]*)"/i) || [])[1] || '';
                const bandwidth = parseInt((attrs.match(/bandwidth="(\\d+)"/i) || [])[1] || '0', 10) || 0;
                const width = parseInt((attrs.match(/width="(\\d+)"/i) || [])[1] || '0', 10) || 0;
                const height = parseInt((attrs.match(/height="(\\d+)"/i) || [])[1] || '0', 10) || 0;

                const rep = { url, codecs, bandwidth, width, height };
                if (isAudioSet && (!isVideoSet || /^mp4a/i.test(codecs) || /mimeType="audio\\//i.test(attrs))) {
                    audioReps.push(rep);
                } else if (isVideoSet) {
                    videoReps.push(rep);
                }
            }
        }

        const sortVideos = (a, b) => (b.width * b.height - a.width * a.height) || (b.bandwidth - a.bandwidth);
        const avc1Videos = videoReps.filter(r => /^avc1/i.test(r.codecs)).sort(sortVideos);
        const allVideos = videoReps.slice().sort(sortVideos);
        const mp4aAudios = audioReps.filter(r => /^mp4a/i.test(r.codecs)).sort((a, b) => b.bandwidth - a.bandwidth);
        const allAudios = audioReps.slice().sort((a, b) => b.bandwidth - a.bandwidth);

        const audioUrl = (mp4aAudios[0] || allAudios[0])?.url || null;
        const avc1VideoUrl = avc1Videos[0]?.url || null;
        const videoUrl = avc1VideoUrl || allVideos[0]?.url || null;

        if (!videoUrl && !audioUrl) return null;
        return { videoUrl, avc1VideoUrl, audioUrl };
    }

    function bufferHasAudioAtom(buf) {
        if (!buf || !buf.length) return false;
        const text = buf.toString('latin1');
        return (
            text.includes('mp4a') ||
            text.includes('soun') ||
            text.includes('Opus') ||
            text.includes('ac-4') ||
            text.includes('ec-3')
        );
    }

    function inspectTopLevelMoov(buf) {
        let pos = 0;
        while (pos + 8 <= buf.length) {
            let size = buf.readUInt32BE(pos);
            const type = buf.toString('ascii', pos + 4, pos + 8);
            if (size === 1) {
                if (pos + 16 > buf.length) break;
                size = Number(buf.readBigUInt64BE(pos + 8));
            } else if (size === 0) {
                break;
            }
            if (!Number.isFinite(size) || size < 8) break;
            if (type === 'moov') {
                if (pos + size <= buf.length) {
                    return { completeMoov: buf.subarray(pos, pos + size) };
                }
                return { moovOffset: pos, moovSize: size };
            }
            if (type === 'mdat') {
                return { mdatBeforeMoov: true };
            }
            pos += size;
        }
        return {};
    }

    async function readBoundedBytes(res, maxBytes) {
        if (!res.body || typeof res.body.getReader !== 'function') {
            const ab = await res.arrayBuffer();
            return Buffer.from(ab).subarray(0, maxBytes);
        }
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        try {
            while (total < maxBytes) {
                const { done, value } = await reader.read();
                if (done || !value) break;
                const remaining = maxBytes - total;
                chunks.push(value.length > remaining ? value.subarray(0, remaining) : value);
                total += Math.min(value.length, remaining);
                if (total >= maxBytes) {
                    try { await reader.cancel(); } catch {}
                    break;
                }
            }
        } catch {}
        return Buffer.concat(chunks.map(c => Buffer.from(c)));
    }

    async function mp4HasAudioTrack(url) {
        try {
            const res = await fetch(url, {
                headers: { Range: 'bytes=0-65535' },
                signal: AbortSignal.timeout(4000),
                dispatcher
            });
            if (!res.ok) return null;
            const buf = await readBoundedBytes(res, 65536);
            if (!buf.length) return null;

            const inspection = inspectTopLevelMoov(buf);
            if (inspection.completeMoov) {
                return bufferHasAudioAtom(inspection.completeMoov);
            }
            if (inspection.moovOffset !== undefined && inspection.moovSize <= 2 * 1024 * 1024) {
                const moovRes = await fetch(url, {
                    headers: { Range: \`bytes=\${inspection.moovOffset}-\${inspection.moovOffset + inspection.moovSize - 1}\` },
                    signal: AbortSignal.timeout(4000),
                    dispatcher
                });
                if (moovRes.ok) {
                    const moovBuf = await readBoundedBytes(moovRes, inspection.moovSize);
                    return bufferHasAudioAtom(moovBuf);
                }
            }
            if (inspection.mdatBeforeMoov) {
                const contentRange = res.headers.get('content-range') || '';
                const totalMatch = contentRange.match(/\\/(\\d+)$/);
                const total = totalMatch ? Number(totalMatch[1]) : 0;
                if (total > 65536) {
                    const start = Math.max(0, total - 131072);
                    const tailRes = await fetch(url, {
                        headers: { Range: \`bytes=\${start}-\${total - 1}\` },
                        signal: AbortSignal.timeout(4000),
                        dispatcher
                    });
                    if (tailRes.ok) {
                        const tailBuf = await readBoundedBytes(tailRes, 131072);
                        if (tailBuf.toString('latin1').includes('moov')) {
                            return bufferHasAudioAtom(tailBuf);
                        }
                    }
                }
            }
            return null;
        } catch {
            return null;
        }
    }

    function getEfgTag(videoUrl) {
        try {
            const efg = new URL(videoUrl).searchParams.get('efg');
            if (!efg) return '';
            return JSON.parse(Buffer.from(efg, 'base64').toString('utf8'))?.vencode_tag || '';
        } catch {
            return '';
        }
    }

    async function pickPlayableVideo(candidates, dashManifest, hasAudioFlag) {
        const seen = new Set();
        const unique = [];
        for (const c of candidates) {
            if (!c?.url || seen.has(c.url)) continue;
            seen.add(c.url);
            const tag = getEfgTag(c.url);
            unique.push({
                url: c.url,
                area: (c.width || 0) * (c.height || 0),
                isProgressive: tag.includes('xpv_progressive'),
                isDashVideoOnly: tag.includes('ig-xpvds')
            });
        }

        unique.sort((a, b) => {
            if (a.isProgressive !== b.isProgressive) return a.isProgressive ? -1 : 1;
            return b.area - a.area;
        });

        if (hasAudioFlag === false) {
            return unique[0]?.url || parseDashManifest(dashManifest)?.videoUrl || null;
        }

        let anyProbedFalse = false;
        for (const candidate of unique) {
            const hasAudio = await mp4HasAudioTrack(candidate.url);
            if (hasAudio === true) {
                return candidate.url;
            }
            if (hasAudio === false) {
                anyProbedFalse = true;
            }
        }

        const dash = parseDashManifest(dashManifest);
        if (dash?.audioUrl && (anyProbedFalse || !unique.length || unique[0].isDashVideoOnly)) {
            const videoStreamUrl = dash.avc1VideoUrl || unique[0]?.url || dash.videoUrl;
            if (videoStreamUrl) {
                return [videoStreamUrl, dash.audioUrl];
            }
        }

        if (unique[0]?.url) return unique[0].url;
        if (dash?.videoUrl && dash?.audioUrl) return [dash.videoUrl, dash.audioUrl];
        return dash?.videoUrl || null;
    }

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
                    (candidate.video_versions?.length || candidate.video_dash_manifest || candidate.carousel_media?.length || candidate.image_versions2?.candidates?.length)
                ) {
                    matches.push(candidate);
                }
            }
            if (cur.code === id && (cur.video_versions?.length || cur.video_dash_manifest || cur.carousel_media?.length || cur.image_versions2?.candidates?.length)) {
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

  src = src.replace(anchorGql, helpersBlock + anchorGql);

  // 3. Replace extractOldPost + extractNewPost + getPost cleanly
  const extractAndGetPostRegex = /    function extractOldPost\(data, id, alwaysProxy\) \{[\s\S]*?\n    async function usernameToId/;
  if (!extractAndGetPostRegex.test(src)) {
    throw new Error('Could not find extractOldPost..getPost block in instagram.js');
  }

  const patchedExtractors = `    async function extractOldPost(data, id, alwaysProxy) {
        const shortcodeMedia = data?.gql_data?.shortcode_media || data?.gql_data?.xdt_shortcode_media;
        const sidecar = shortcodeMedia?.edge_sidecar_to_children;

        if (sidecar) {
            const validEdges = sidecar.edges.filter(e => e.node?.display_url);
            const picker = [];
            for (let i = 0; i < validEdges.length; i++) {
                const e = validEdges[i];
                const isVideo = Boolean(e.node?.is_video && e.node?.video_url);
                const type = isVideo ? "video" : "photo";
                const itemExt = type === "video" ? "mp4" : "jpg";

                let url = e.node?.display_url;
                let proxyFile = null;
                if (isVideo) {
                    const resolved = await pickPlayableVideo(
                        [{ url: e.node.video_url }],
                        e.node?.dash_info?.video_dash_manifest,
                        e.node?.has_audio
                    );
                    if (Array.isArray(resolved)) {
                        proxyFile = createStream({
                            service: "instagram",
                            type: "merge",
                            url: resolved,
                            filename: \`instagram_\${id}_\${i + 1}.mp4\`
                        });
                        url = proxyFile;
                    } else {
                        url = resolved || e.node.video_url;
                    }
                }

                if (!proxyFile && alwaysProxy) {
                    proxyFile = createStream({
                        service: "instagram",
                        type: "proxy",
                        url,
                        filename: \`instagram_\${id}_\${i + 1}.\${itemExt}\`
                    });
                }

                picker.push({
                    type,
                    url: proxyFile || url,
                    /* thumbnails have \`Cross-Origin-Resource-Policy\`
                    ** set to \`same-origin\`, so we need to proxy them */
                    thumb: createStream({
                        service: "instagram",
                        type: "proxy",
                        url: e.node?.display_url,
                        filename: \`instagram_\${id}_\${i + 1}.jpg\`
                    })
                });
            }

            if (picker.length) return { picker }
        }

        if (shortcodeMedia?.video_url) {
            const resolved = await pickPlayableVideo(
                [{ url: shortcodeMedia.video_url }],
                shortcodeMedia?.dash_info?.video_dash_manifest,
                shortcodeMedia?.has_audio
            );
            return {
                urls: resolved || shortcodeMedia.video_url,
                filename: \`instagram_\${id}.mp4\`,
                audioFilename: \`instagram_\${id}_audio\`
            }
        }

        if (shortcodeMedia?.display_url) {
            return {
                urls: shortcodeMedia.display_url,
                isPhoto: true,
                filename: \`instagram_\${id}.jpg\`,
            }
        }
    }

    async function extractNewPost(data, id, alwaysProxy) {
        const carousel = data.carousel_media;
        if (carousel) {
            const validItems = carousel.filter(e => e?.image_versions2);
            const picker = [];
            for (let i = 0; i < validItems.length; i++) {
                const e = validItems[i];
                const isVideo = Boolean(e.video_versions?.length || parseDashManifest(e.video_dash_manifest)?.videoUrl);
                const type = isVideo ? "video" : "photo";
                const imageUrl = e.image_versions2.candidates[0].url;

                let url = imageUrl;
                const itemExt = type === "video" ? "mp4" : "jpg";
                let proxyFile = null;

                if (type === "video") {
                    const resolved = await pickPlayableVideo(
                        e.video_versions || [],
                        e.video_dash_manifest,
                        e.has_audio
                    );
                    if (Array.isArray(resolved)) {
                        proxyFile = createStream({
                            service: "instagram",
                            type: "merge",
                            url: resolved,
                            filename: \`instagram_\${id}_\${i + 1}.mp4\`
                        });
                        url = proxyFile;
                    } else if (resolved) {
                        url = resolved;
                    }
                }

                if (!proxyFile && alwaysProxy) {
                    proxyFile = createStream({
                        service: "instagram",
                        type: "proxy",
                        url,
                        filename: \`instagram_\${id}_\${i + 1}.\${itemExt}\`
                    });
                }

                picker.push({
                    type,
                    url: proxyFile || url,
                    /* thumbnails have \`Cross-Origin-Resource-Policy\`
                    ** set to \`same-origin\`, so we need to always proxy them */
                    thumb: createStream({
                        service: "instagram",
                        type: "proxy",
                        url: imageUrl,
                        filename: \`instagram_\${id}_\${i + 1}.jpg\`
                    })
                });
            }

            if (picker.length) return { picker }
        } else if (data.video_versions?.length || parseDashManifest(data.video_dash_manifest)?.videoUrl) {
            const resolved = await pickPlayableVideo(
                data.video_versions || [],
                data.video_dash_manifest,
                data.has_audio
            );
            if (resolved) {
                return {
                    urls: resolved,
                    filename: \`instagram_\${id}.mp4\`,
                    audioFilename: \`instagram_\${id}_audio\`
                };
            }
        } else if (data.image_versions2?.candidates) {
            return {
                urls: data.image_versions2.candidates[0].url,
                isPhoto: true,
                filename: \`instagram_\${id}.jpg\`,
            }
        }
    }

    async function getPost(id, alwaysProxy) {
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
                candidate.video_dash_manifest ||
                candidate.carousel_media?.length ||
                candidate.image_versions2?.candidates?.length
            );
        };

        let data, result, sawIncompleteEmbed = false;
        const safeCall = async (fn) => {
            try { return await fn(); } catch { return null; }
        };

        const cookie = getCookie('instagram');
        const bearer = getCookie('instagram_bearer');
        const token = bearer?.values()?.token;

        // get media_id for mobile api, three methods
        let media_id = await safeCall(() => getMediaId(id));
        if (!media_id && token) media_id = await safeCall(() => getMediaId(id, { token }));
        if (!media_id && cookie) media_id = await safeCall(() => getMediaId(id, { cookie }));

        // mobile api (bearer)
        if (media_id && token) data = await safeCall(() => requestMobileApi(media_id, { token }));

        // mobile api (no cookie, cookie)
        if (media_id && !hasData(data)) data = await safeCall(() => requestMobileApi(media_id));
        if (media_id && cookie && !hasData(data)) data = await safeCall(() => requestMobileApi(media_id, { cookie }));

        // html embed (no cookie, cookie)
        if (!hasData(data)) {
            const htmlCandidate = await safeCall(() => requestHTML(id));
            if (hasData(htmlCandidate)) data = htmlCandidate;
            else if (isIncompleteEmbed(htmlCandidate)) sawIncompleteEmbed = true;
        }
        if (!hasData(data) && cookie) {
            const htmlCandidate = await safeCall(() => requestHTML(id, cookie));
            if (hasData(htmlCandidate)) data = htmlCandidate;
            else if (isIncompleteEmbed(htmlCandidate)) sawIncompleteEmbed = true;
        }

        // full web page embedded JSON (handles Reels where /embed/captioned/ strips video_url)
        if (!hasData(data)) data = await safeCall(() => requestWebPage(id));
        if (!hasData(data) && cookie) data = await safeCall(() => requestWebPage(id, cookie));

        // web app graphql api (no cookie, cookie)
        if (!hasData(data)) data = await safeCall(() => requestGQL(id));
        if (!hasData(data) && cookie) data = await safeCall(() => requestGQL(id, cookie));

        if (!hasData(data)) {
            const errCtx = await getErrorContext(id);
            if (sawIncompleteEmbed && errCtx?.error === 'fetch.empty') {
                return { error: 'fetch.fail' };
            }
            return errCtx;
        }

        if (data?.gql_data) {
            result = await extractOldPost(data, id, alwaysProxy)
        } else {
            result = await extractNewPost(data, id, alwaysProxy)
        }

        if (result) return result;
        return { error: "fetch.empty" }
    }

    async function usernameToId`;

  src = src.replace(extractAndGetPostRegex, patchedExtractors);

  fs.writeFileSync(filePath, src, 'utf8');
  console.log('[patch-cobalt] Successfully patched', filePath);
}

function patchMatchAction(filePath = DEFAULT_MATCH_ACTION_PATH) {
  let src = fs.readFileSync(filePath, 'utf8');

  if (src.includes('__SINDY_IG_MERGE_ACTION__')) {
    console.log('[patch-cobalt] match-action patch already applied.');
    return;
  }

  const target = `                case "facebook":
                case "instagram":
                case "tumblr":`;

  if (!src.includes(target)) {
    throw new Error('Could not find instagram case in match-action.js');
  }

  const replacement = `                // __SINDY_IG_MERGE_ACTION__
                case "instagram":
                    if (Array.isArray(r.urls)) {
                        params = { type: "merge" };
                    } else {
                        responseType = "redirect";
                    }
                    break;

                case "facebook":
                case "tumblr":`;

  src = src.replace(target, replacement);
  fs.writeFileSync(filePath, src, 'utf8');
  console.log('[patch-cobalt] Successfully patched', filePath);
}

if (require.main === module) {
  const igPath = process.argv[2] || DEFAULT_IG_PATH;
  const matchActionPath = process.argv[3] || DEFAULT_MATCH_ACTION_PATH;
  patchInstagram(igPath);
  patchMatchAction(matchActionPath);
}

module.exports = { patchInstagram, patchMatchAction };
