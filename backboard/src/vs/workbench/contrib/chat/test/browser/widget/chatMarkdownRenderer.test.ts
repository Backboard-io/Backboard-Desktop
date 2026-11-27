/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { MarkdownString } from '../../../../../../base/common/htmlContent.js';
import { URI } from '../../../../../../base/common/uri.js';
import { assertSnapshot } from '../../../../../../base/test/common/snapshot.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { ChatContentMarkdownRenderer, isBackboardGeneratedImage, isBackboardGeneratedVideo, withChatMarkdownBaseUri } from '../../../browser/widget/chatContentMarkdownRenderer.js';
import { workbenchInstantiationService } from '../../../../../test/browser/workbenchTestServices.js';

suite('ChatMarkdownRenderer', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	let testRenderer: ChatContentMarkdownRenderer;
	setup(() => {
		const instantiationService = store.add(workbenchInstantiationService(undefined, store));
		testRenderer = instantiationService.createInstance(ChatContentMarkdownRenderer);
	});

	test('simple', async () => {
		const md = new MarkdownString('a');
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.textContent);
	});

	test('resolves local images and file links against the session directory', () => {
		const markdown = new MarkdownString('![Pattern](render-smoke/pattern.png) [Report](render-smoke/report.md)');
		const content = withChatMarkdownBaseUri(markdown, URI.file('/workspace/project'));
		const rendered = store.add(testRenderer.render(content));
		const image = rendered.element.querySelector('img');
		assert.deepStrictEqual({
			imagePath: image ? URI.parse(image.src).path : undefined,
			link: rendered.element.querySelector('a')?.dataset.href,
			originalBase: markdown.baseUri,
		}, {
			imagePath: '/workspace/project/render-smoke/pattern.png',
			link: 'file:///workspace/project/render-smoke/report.md',
			originalBase: undefined,
		});
	});

	test('preserves explicit markdown bases and remote image restrictions', () => {
		const markdown = new MarkdownString('![Remote](https://example.com/tracker.png)');
		markdown.baseUri = URI.file('/workspace/report.md');
		const content = withChatMarkdownBaseUri(markdown, URI.file('/different/session'));
		const rendered = store.add(testRenderer.render(content));
		assert.deepStrictEqual({
			preserved: content === markdown,
			remoteImages: rendered.element.querySelectorAll('img').length,
		}, { preserved: true, remoteImages: 0 });
	});

	test('plain text fast path preserves rendered markdown shape', () => {
		const md = new MarkdownString('Hello, world. This is plain.', { isTrusted: true, supportHtml: true, supportThemeIcons: true });
		const result = store.add(testRenderer.render(md));

		assert.deepStrictEqual({
			outerHTML: result.element.outerHTML,
			textContent: result.element.textContent,
		}, {
			outerHTML: '<div class="rendered-markdown"><p>Hello, world. This is plain.</p></div>',
			textContent: 'Hello, world. This is plain.',
		});
	});

	test('plain text fast path reuses target element', () => {
		const md = new MarkdownString('Hello, world.');
		const target = document.createElement('div');
		target.appendChild(document.createElement('span'));
		const result = store.add(testRenderer.render(md, undefined, target));

		assert.deepStrictEqual({
			sameElement: result.element === target,
			outerHTML: target.outerHTML,
		}, {
			sameElement: true,
			outerHTML: '<div class="rendered-markdown"><p>Hello, world.</p></div>',
		});
	});

	test('supportHtml with one-line markdown', async () => {
		const md = new MarkdownString('**hello**');
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);

		const md2 = new MarkdownString('1. [_hello_](https://example.com) test **text**');
		md2.supportHtml = true;
		const result2 = store.add(testRenderer.render(md2));
		await assertSnapshot(result2.element.outerHTML);
	});

	test('invalid HTML', async () => {
		const md = new MarkdownString('1<canvas>2<details>3</details></canvas>4');
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);
	});

	test('invalid HTML with attributes', async () => {
		const md = new MarkdownString('1<details id="id1" style="display: none">2<details id="my id 2">3</details></details>4');
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);
	});

	test('valid HTML', async () => {
		const md = new MarkdownString(`
<h1>heading</h1>
<ul>
	<li>1</li>
	<li><b>hi</b></li>
</ul>
<pre><code>code here</code></pre>`);
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);
	});

	test('mixed valid and invalid HTML', async () => {
		const md = new MarkdownString(`
<h1>heading</h1>
<details>
<ul>
	<li><span><details><i>1</i></details></span></li>
	<li><b>hi</b></li>
</ul>
</details>
<pre><canvas>canvas here</canvas></pre><details></details>`);
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);
	});

	test('self-closing elements', async () => {
		{
			const md = new MarkdownString('<area><hr><br><input type="text" value="test">');
			md.supportHtml = true;
			const result = store.add(testRenderer.render(md));
			await assertSnapshot(result.element.outerHTML);
		}
		{
			const md = new MarkdownString('<area><hr><br><input type="checkbox">');
			md.supportHtml = true;
			const result = store.add(testRenderer.render(md));
			await assertSnapshot(result.element.outerHTML);
		}
	});

	test('html comments', async () => {
		const md = new MarkdownString('<!-- comment1 <div></div> --><div>content</div><!-- comment2 -->');
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);
	});

	test('CDATA', async () => {
		const md = new MarkdownString('<![CDATA[<div>content</div>]]>');
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);
	});

	test('remote images are disallowed', async () => {
		const md = new MarkdownString('<img src="http://disallowed.com/image.jpg">');
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		await assertSnapshot(result.element.outerHTML);
	});

	test('Backboard generated images render inside chat', () => {
		const imageUrl = 'https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-images/dog.jpg';
		const md = new MarkdownString(`![Generated image](${imageUrl})`);
		const result = store.add(testRenderer.render(md));
		const image = result.element.querySelector('img');

		assert.ok(image, `Expected an image in: ${result.element.outerHTML}`);
		assert.strictEqual(image.getAttribute('src'), imageUrl);
		assert.strictEqual(image.getAttribute('alt'), 'Generated image');
		assert.strictEqual(result.element.textContent, '');
	});

	test('Backboard generated videos render as an inline player instead of an image', () => {
		// The stored bucket path is `generated-video/` (singular), as returned by
		// the video tool; rendering must not depend on the plural project folder.
		const videoUrl = 'https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-video/e147512d-f009-458f-9e87-35b144a12a55.mp4';
		const md = new MarkdownString(`Here's your video.\n\n![Generated video](${videoUrl})\n\nSaved to \`generated-videos/generated-c362705e55d2.mp4\`.`);
		const result = store.add(testRenderer.render(md));
		const video = result.element.querySelector('video');

		assert.ok(video, `Expected a video player in: ${result.element.outerHTML}`);
		assert.strictEqual(result.element.querySelector('img'), null);
		assert.strictEqual(video!.getAttribute('src'), videoUrl);
		assert.strictEqual(video!.getAttribute('aria-label'), 'Generated video');
		assert.ok(video!.hasAttribute('controls'), 'Generated clips must be playable inline.');
	});

	test('a plural generated-videos URL also renders as a player', () => {
		const videoUrl = 'https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-videos/clip.mp4';
		const result = store.add(testRenderer.render(new MarkdownString(`![a rolling ball](${videoUrl})`)));

		assert.ok(result.element.querySelector('video'), `Expected a video player in: ${result.element.outerHTML}`);
	});

	test('a clip saved into the workspace renders as a player', () => {
		const markdown = withChatMarkdownBaseUri(
			new MarkdownString('![cat](generated-videos/cat-walking-5s.mp4)'),
			URI.file('/workspace/project'),
		);
		const result = store.add(testRenderer.render(markdown));
		const video = result.element.querySelector('video');

		assert.ok(video, `Expected a video player in: ${result.element.outerHTML}`);
		assert.ok((video!.getAttribute('src') ?? '').endsWith('/workspace/project/generated-videos/cat-walking-5s.mp4'), video!.getAttribute('src') ?? '');
		assert.strictEqual(result.element.querySelector('img'), null);
	});

	test('a generated SVG shows the copy saved into the session folder', () => {
		const bucket = 'https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-images';
		const shown = (body: string, inFolder = true) => {
			const markdown = new MarkdownString(body);
			const result = store.add(testRenderer.render(inFolder ? withChatMarkdownBaseUri(markdown, URI.file('/workspace/project')) : markdown));
			const image = result.element.querySelector('img');
			const src = image?.getAttribute('src');
			return src?.startsWith('https:') ? src : src && URI.parse(src).path;
		};
		assert.deepStrictEqual({
			svg: shown(`Done.\n\n![Apple](${bucket}/apple.svg)\n\nSaved to \`generated-images/generated-b72bb587fc46.svg\`.`),
			extensionless: shown(`![Apple](${bucket}/apple)\n\nSaved to \`generated-images/generated-b72bb587fc46.svg\`.`),
			raster: shown(`![Dog](${bucket}/dog.png)\n\nSaved to \`generated-images/generated-1.png\`.`),
			notSaved: shown(`![Apple](${bucket}/apple.svg)`),
			outsideFolder: shown(`![Apple](${bucket}/apple.svg)\n\nSaved to \`generated-images/../../../etc/apple.svg\`.`),
			noFolder: shown(`![Apple](${bucket}/apple.svg)\n\nSaved to \`generated-images/apple.svg\`.`, false),
		}, {
			svg: '/workspace/project/generated-images/generated-b72bb587fc46.svg',
			extensionless: '/workspace/project/generated-images/generated-b72bb587fc46.svg',
			raster: `${bucket}/dog.png`,
			notSaved: `${bucket}/apple.svg`,
			outsideFolder: `${bucket}/apple.svg`,
			noFolder: `${bucket}/apple.svg`,
		});
	});

	test('a remote clip on another host is neither rendered nor upgraded', () => {
		const result = store.add(testRenderer.render(new MarkdownString('![clip](https://cdn.example.com/clip.mp4)')));

		assert.strictEqual(result.element.querySelector('video'), null);
		assert.strictEqual(result.element.querySelector('img'), null);
	});

	test('a singular generated-image URL survives the remote-media barrier', () => {
		const imageUrl = 'https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-image/e147512d-f009-458f-9e87-35b144a12a55.png';
		const result = store.add(testRenderer.render(new MarkdownString(`![Generated image](${imageUrl})`)));
		const image = result.element.querySelector('img');

		assert.ok(image, `Expected an image in: ${result.element.outerHTML}`);
		assert.strictEqual(image!.getAttribute('src'), imageUrl);
	});

	test('a non-Backboard image is still not upgraded to a player', () => {
		const md = new MarkdownString('![clip](https://example.com/generated-videos/clip.mp4)');
		const result = store.add(testRenderer.render(md));

		assert.strictEqual(result.element.querySelector('video'), null);
	});

	test('only the Backboard generated-media HTTPS paths are allowlisted', () => {
		assert.strictEqual(isBackboardGeneratedImage(URI.parse('https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-images/dog.jpg')), true);
		assert.strictEqual(isBackboardGeneratedImage(URI.parse('https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-image/dog.jpg')), true);
		assert.strictEqual(isBackboardGeneratedImage(URI.parse('http://backboard-prod.s3.ca-central-1.amazonaws.com/generated-images/dog.jpg')), false);
		assert.strictEqual(isBackboardGeneratedImage(URI.parse('https://backboard-prod.s3.ca-central-1.amazonaws.com/private/dog.jpg')), false);
		assert.strictEqual(isBackboardGeneratedImage(URI.parse('https://example.com/generated-images/dog.jpg')), false);
		assert.strictEqual(isBackboardGeneratedVideo(URI.parse('https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-video/clip.mp4')), true);
		assert.strictEqual(isBackboardGeneratedVideo(URI.parse('https://backboard-prod.s3.ca-central-1.amazonaws.com/generated-videos/clip.mp4')), true);
		assert.strictEqual(isBackboardGeneratedVideo(URI.parse('https://example.com/generated-video/clip.mp4')), false);
		assert.strictEqual(isBackboardGeneratedVideo(URI.parse('https://backboard-prod.s3.ca-central-1.amazonaws.com/private/clip.mp4')), false);
	});

	test('code block ending at end of content does not leak body tag', async () => {
		const md = new MarkdownString('text\n```ts\nconst x = 1;\n```');
		md.supportHtml = true;
		const result = store.add(testRenderer.render(md));
		const textContent = result.element.textContent;
		assert.ok(!textContent?.includes('</body>'), `Rendered text should not contain </body>, got: ${textContent}`);
	});

	test('fillInIncompleteTokens closes bare codespan when supportHtml is set', () => {
		// Regression: the chat content renderer wraps `supportHtml` markdown
		// in `<body>...</body>`, which produces a trailing html token. The
		// paragraph/codespan fixup in `fillInIncompleteTokens` must still
		// fire so streaming a partial backtick (e.g. the agent host
		// "Created isolated worktree for branch `xyz" announcement) does
		// not leave a bare ` in the DOM until the closing backtick arrives.
		const md = new MarkdownString('Created isolated worktree for branch `xyz', { supportHtml: true });
		const result = store.add(testRenderer.render(md, { fillInIncompleteTokens: true }));

		const codeEl = result.element.querySelector('code');
		assert.ok(codeEl, `Expected a <code> element in: ${result.element.outerHTML}`);
		assert.strictEqual(codeEl!.textContent, 'xyz');
		assert.ok(!result.element.textContent?.includes('`'), `Rendered text should not contain a bare backtick, got: ${result.element.textContent}`);
	});
});
