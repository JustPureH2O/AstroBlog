/**
 * <single-music-player> — 正文用单曲播放器。
 *
 * 设计目标：
 * - 只播放一首歌，不包含歌单、上一首/下一首、随机播放等歌单语义。
 * - 从 Meting API 的 type=song 接口读取歌曲信息，再抓取 lrc 歌词与 pic 封面。
 * - 一个自定义元素即可工作；不依赖 Firefly 的全局 MusicManager。
 * - 通过 Shadow DOM 隔离正文排版，主题色 / 卡片色仍然继承站点 CSS 变量。
 *
 * 用法（Markdown，内联引导脚本可兼容 Swup 切页）：
 *   <script>
 *     if (!customElements.get("single-music-player") && !document.querySelector("script[data-single-music-player]")) {
 *       const s = document.createElement("script");
 *       s.type = "module";
 *       s.src = "/scripts/single-music-player.js";
 *       s.dataset.singleMusicPlayer = "";
 *       document.head.appendChild(s);
 *     }
 *   </script>
 *   <div><single-music-player song-id="347230" server="netease"></single-music-player></div>
 *
 * 用法（Astro / MDX）：
 *   import SingleMusic from "@/components/misc/SingleMusic.astro";
 *   <SingleMusic songId="347230" server="netease" />
 */
(() => {
	if (
		!("customElements" in window) ||
		customElements.get("single-music-player")
	) {
		return;
	}

	const DEFAULT_API =
		"https://api.injahow.cn/meting/?server=:server&type=:type&id=:id";
	const DEFAULT_FALLBACK_API =
		"https://api.i-meto.com/meting/api?server=:server&type=:type&id=:id&r=:r";
	const DEFAULT_SERVER = "netease";
	const DEFAULT_TIMEOUT = 12000;
	const MAX_SOURCES = 6;

	const ICONS = {
		play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M8 5v14l11-7z"/></svg>',
		pause:
			'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
		music:
			'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>',
		subtitles:
			'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-2 12H6v-2h12v2Zm0-4H6v-2h12v2Z"/></svg>',
		chevron:
			'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41Z"/></svg>',
	};

	const LABELS = {
		zh: {
			play: "播放",
			pause: "暂停",
			lyrics: "歌词",
			noLyrics: "暂无歌词",
			loadingLyrics: "正在加载歌词…",
			failedLyrics: "歌词加载失败",
			loading: "正在获取单曲…",
			loadingHint: "从 Meting API 获取封面、歌词与音频",
			error: "单曲加载失败",
			retryHint: "点击播放按钮重试",
			audioError: "音频加载失败",
			missingId: "缺少 song-id 属性",
			unknownTitle: "未知曲目",
			unknownArtist: "未知艺术家",
			cover: "封面",
			progress: "播放进度",
			source: "Meting",
			ready: "单曲已就绪",
			playing: "正在播放",
			paused: "已暂停",
		},
		en: {
			play: "Play",
			pause: "Pause",
			lyrics: "Lyrics",
			noLyrics: "No lyrics available",
			loadingLyrics: "Loading lyrics…",
			failedLyrics: "Failed to load lyrics",
			loading: "Loading track…",
			loadingHint: "Fetching cover, lyrics and audio from Meting API",
			error: "Failed to load track",
			retryHint: "Press play to retry",
			audioError: "Audio failed to load",
			missingId: "Missing song-id attribute",
			unknownTitle: "Unknown track",
			unknownArtist: "Unknown artist",
			cover: "Cover",
			progress: "Playback progress",
			source: "Meting",
			ready: "Track ready",
			playing: "Playing",
			paused: "Paused",
		},
	};

	const CSS = `
		:host {
			display: block;
			margin: 1.75rem 0;
			font-family: inherit;
			color: inherit;
			--sm-accent: var(--primary, #6366f1);
			--sm-muted: var(--content-meta, rgba(0, 0, 0, 0.62));
			--sm-line: var(--line-divider, rgba(0, 0, 0, 0.08));
			--sm-card: var(--card-bg, #fff);
			--sm-soft: var(--btn-regular-bg, rgba(0, 0, 0, 0.05));
			--sm-soft-hover: var(--btn-regular-bg-hover, rgba(0, 0, 0, 0.08));
			--sm-radius: min(var(--radius-large, 1rem), 1.25rem);
		}

		*,
		*::before,
		*::after {
			box-sizing: border-box;
		}

		.sm-card {
			position: relative;
			isolation: isolate;
			overflow: hidden;
			padding: clamp(0.9rem, 2.4vw, 1.15rem);
			border: 1px solid var(--sm-line);
			border-radius: calc(var(--sm-radius) + 0.15rem);
			background: var(--sm-card);
			box-shadow: 0 18px 42px -34px color-mix(in oklab, var(--sm-accent) 60%, transparent);
		}

		.sm-card::before {
			content: "";
			position: absolute;
			inset: 0;
			z-index: 0;
			pointer-events: none;
			background:
				radial-gradient(120% 130% at 0% 0%, color-mix(in oklab, var(--sm-accent) 10%, transparent), transparent 55%),
				radial-gradient(90% 110% at 100% 100%, color-mix(in oklab, var(--sm-accent) 6%, transparent), transparent 60%);
		}

		.sm-stage,
		.sm-progress-row,
		.sm-toolbar,
		.sm-lyrics {
			position: relative;
			z-index: 1;
		}

		.sm-stage {
			display: grid;
			grid-template-columns: clamp(84px, 18vw, 112px) minmax(0, 1fr) 52px;
			gap: 0.9rem;
			align-items: center;
		}

		.sm-cover-wrap {
			position: relative;
			aspect-ratio: 1;
			overflow: hidden;
			border-radius: calc(var(--sm-radius) * 0.78);
			background: var(--sm-soft);
			box-shadow: 0 14px 28px -22px rgba(0, 0, 0, 0.55);
		}

		.sm-cover-fallback {
			position: absolute;
			inset: 0;
			display: flex;
			align-items: center;
			justify-content: center;
			color: var(--sm-accent);
			opacity: 0.32;
		}

		.sm-cover-fallback svg {
			width: 38%;
			height: 38%;
		}

		.sm-cover {
			position: absolute;
			inset: 0;
			width: 100%;
			height: 100%;
			object-fit: cover;
			opacity: 0;
			transition: opacity 0.35s ease, transform 0.5s ease;
		}

		.sm-cover.is-ready {
			opacity: 1;
		}

		.sm-card.is-playing .sm-cover.is-ready {
			transform: scale(1.035);
		}

		.sm-cover-play {
			position: absolute;
			inset: 0;
			display: flex;
			align-items: center;
			justify-content: center;
			padding: 0;
			border: 0;
			background: rgba(0, 0, 0, 0.3);
			color: #fff;
			cursor: pointer;
			opacity: 0;
			transition: opacity 0.2s ease;
		}

		.sm-cover-play:hover,
		.sm-cover-play:focus-visible {
			opacity: 1;
		}

		.sm-cover-play:focus-visible {
			outline: 2px solid var(--sm-accent);
			outline-offset: -4px;
		}

		.sm-cover-play:disabled {
			cursor: default;
		}

		.sm-cover-play .sm-icon svg {
			width: 30px;
			height: 30px;
			filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.35));
		}

		.sm-info {
			min-width: 0;
		}

		.sm-eyebrow {
			display: flex;
			align-items: center;
			gap: 0.35rem;
			min-width: 0;
			font-size: 0.625rem;
			font-weight: 700;
			letter-spacing: 0.16em;
			line-height: 1;
			text-transform: uppercase;
			color: var(--sm-muted);
		}

		.sm-dot {
			width: 6px;
			height: 6px;
			flex: none;
			border-radius: 50%;
			background: var(--sm-accent);
			box-shadow: 0 0 0 3px color-mix(in oklab, var(--sm-accent) 14%, transparent);
		}

		.sm-source {
			margin-left: auto;
			padding: 0.2rem 0.42rem;
			border-radius: 999px;
			background: var(--sm-soft);
			font-size: 0.5625rem;
			letter-spacing: 0.08em;
			color: var(--sm-muted);
		}

		.sm-title {
			margin-top: 0.35rem;
			display: -webkit-box;
			overflow: hidden;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			font-size: clamp(1rem, 2.2vw, 1.15rem);
			font-weight: 800;
			line-height: 1.28;
			letter-spacing: -0.01em;
			word-break: break-word;
		}

		.sm-artist {
			margin-top: 0.2rem;
			overflow: hidden;
			font-size: 0.8rem;
			line-height: 1.4;
			color: var(--sm-muted);
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.sm-eq {
			display: flex;
			align-items: flex-end;
			gap: 3px;
			height: 14px;
			margin-top: 0.45rem;
			opacity: 0;
			transition: opacity 0.2s ease;
		}

		.sm-eq span {
			width: 3px;
			height: 4px;
			border-radius: 2px;
			background: var(--sm-accent);
		}

		.sm-card.is-playing .sm-eq {
			opacity: 1;
		}

		.sm-card.is-playing .sm-eq span {
			animation: sm-eq 1.05s ease-in-out infinite;
		}

		.sm-card.is-playing .sm-eq span:nth-child(2) {
			animation-duration: 0.75s;
			animation-delay: 0.12s;
		}

		.sm-card.is-playing .sm-eq span:nth-child(3) {
			animation-duration: 1.25s;
			animation-delay: 0.24s;
		}

		.sm-play {
			display: flex;
			align-items: center;
			justify-content: center;
			width: 52px;
			height: 52px;
			padding: 0;
			border: 0;
			border-radius: 50%;
			background: var(--sm-accent);
			color: #fff;
			cursor: pointer;
			box-shadow: 0 12px 24px -14px color-mix(in oklab, var(--sm-accent) 85%, transparent);
			transition: transform 0.2s ease, filter 0.2s ease, opacity 0.2s ease;
		}

		.sm-play:hover {
			transform: translateY(-1px) scale(1.03);
			filter: brightness(1.06);
		}

		.sm-play:active {
			transform: scale(0.96);
		}

		.sm-play:focus-visible {
			outline: 2px solid var(--sm-accent);
			outline-offset: 3px;
		}

		.sm-play:disabled {
			opacity: 0.55;
			cursor: wait;
			transform: none;
			filter: none;
		}

		.sm-play .sm-icon svg {
			width: 26px;
			height: 26px;
		}

		.sm-icon {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			line-height: 0;
		}

		.sm-icon svg {
			display: block;
		}

		.is-hidden {
			display: none !important;
		}

		.sm-progress-row {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) auto;
			gap: 0.55rem;
			align-items: center;
			margin-top: 0.85rem;
		}

		.sm-time {
			font-size: 0.6875rem;
			font-variant-numeric: tabular-nums;
			letter-spacing: 0.02em;
			color: var(--sm-muted);
		}

		.sm-progress {
			position: relative;
			display: flex;
			align-items: center;
			height: 18px;
			cursor: pointer;
			outline: none;
			touch-action: none;
		}

		.sm-progress:focus-visible {
			outline: 2px solid var(--sm-accent);
			outline-offset: 3px;
			border-radius: 6px;
		}

		.sm-progress.is-disabled {
			opacity: 0.45;
			pointer-events: none;
		}

		.sm-progress-track {
			width: 100%;
			height: 4px;
			overflow: hidden;
			border-radius: 999px;
			background: color-mix(in oklab, var(--sm-accent) 14%, transparent);
		}

		.sm-progress-fill {
			width: 0;
			height: 100%;
			border-radius: inherit;
			background: var(--sm-accent);
			transition: width 0.08s linear;
		}

		.sm-progress-thumb {
			position: absolute;
			top: 50%;
			left: 0;
			width: 12px;
			height: 12px;
			margin-top: -6px;
			margin-left: -6px;
			border: 2px solid var(--sm-card);
			border-radius: 50%;
			background: var(--sm-accent);
			box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
			opacity: 0;
			pointer-events: none;
			transform: scale(0.8);
			transition: opacity 0.15s ease, transform 0.15s ease;
		}

		.sm-progress:hover .sm-progress-thumb,
		.sm-progress:focus-visible .sm-progress-thumb {
			opacity: 1;
			transform: scale(1);
		}

		.sm-toolbar {
			display: flex;
			align-items: center;
			min-height: 28px;
			margin-top: 0.2rem;
		}

		.sm-lyrics-btn {
			display: inline-flex;
			align-items: center;
			gap: 0.35rem;
			margin-left: -0.5rem;
			padding: 0.35rem 0.5rem;
			border: 0;
			border-radius: 999px;
			background: transparent;
			color: var(--sm-muted);
			font: inherit;
			font-size: 0.75rem;
			font-weight: 600;
			line-height: 1;
			cursor: pointer;
			transition: background 0.2s ease, color 0.2s ease;
		}

		.sm-lyrics-btn:hover {
			background: var(--sm-soft);
			color: var(--sm-accent);
		}

		.sm-lyrics-btn:focus-visible {
			outline: 2px solid var(--sm-accent);
			outline-offset: 2px;
		}

		.sm-lyrics-btn[aria-expanded="true"] {
			background: color-mix(in oklab, var(--sm-accent) 9%, transparent);
			color: var(--sm-accent);
		}

		.sm-lyrics-ico svg {
			display: block;
			width: 17px;
			height: 17px;
		}

		.sm-chevron {
			display: inline-flex;
			transition: transform 0.25s ease;
		}

		.sm-chevron svg {
			display: block;
			width: 14px;
			height: 14px;
		}

		.sm-lyrics-btn[aria-expanded="true"] .sm-chevron {
			transform: rotate(180deg);
		}

		.sm-status {
			position: absolute;
			width: 1px;
			height: 1px;
			margin: -1px;
			padding: 0;
			overflow: hidden;
			clip: rect(0 0 0 0);
			white-space: nowrap;
			border: 0;
		}

		.sm-lyrics {
			display: grid;
			grid-template-rows: 0fr;
			margin-top: 0;
			border-top: 1px solid transparent;
			opacity: 0;
			transition: grid-template-rows 0.3s ease, opacity 0.25s ease, margin 0.3s ease, border-color 0.3s ease;
		}

		.sm-card.is-lyrics-open .sm-lyrics {
			grid-template-rows: 1fr;
			margin-top: 0.6rem;
			border-top-color: var(--sm-line);
			opacity: 1;
		}

		.sm-lyrics-inner {
			overflow: hidden;
			min-height: 0;
		}

		.sm-lyrics-scroll {
			position: relative;
			max-height: 220px;
			overflow-y: auto;
			overscroll-behavior: contain;
			padding: 0.55rem 0.15rem 0.25rem;
			scrollbar-color: color-mix(in oklab, var(--sm-accent) 28%, transparent) transparent;
			scrollbar-width: thin;
		}

		.sm-lyrics-scroll::-webkit-scrollbar {
			width: 6px;
		}

		.sm-lyrics-scroll::-webkit-scrollbar-thumb {
			border-radius: 999px;
			background: color-mix(in oklab, var(--sm-accent) 28%, transparent);
		}

		.sm-lyrics-empty {
			padding: 1rem 0.5rem;
			text-align: center;
			font-size: 0.8125rem;
			line-height: 1.6;
			color: var(--sm-muted);
		}

		.sm-lyric-line {
			padding: 0.35rem 0.55rem;
			border-radius: 0.55rem;
			color: var(--sm-muted);
			font-size: 0.875rem;
			line-height: 1.55;
			text-align: center;
			cursor: pointer;
			transition: color 0.2s ease, background 0.2s ease, transform 0.2s ease, font-weight 0.2s ease;
		}

		.sm-lyric-line:hover {
			color: var(--sm-accent);
		}

		.sm-lyric-line:focus-visible {
			outline: 2px solid var(--sm-accent);
			outline-offset: -2px;
		}

		.sm-lyric-line.is-active {
			background: color-mix(in oklab, var(--sm-accent) 9%, transparent);
			color: var(--sm-accent);
			font-weight: 700;
			transform: scale(1.02);
		}

		.sm-lyric-line.is-plain {
			text-align: left;
			cursor: default;
		}

		.sm-lyric-line.is-plain:hover {
			color: var(--sm-muted);
		}

		.sm-card.is-loading .sm-cover-fallback {
			animation: sm-pulse 1.6s ease-in-out infinite;
		}

		.sm-card.is-loading .sm-title,
		.sm-card.is-loading .sm-artist {
			user-select: none;
			color: transparent;
			border-radius: 6px;
			background: linear-gradient(90deg, var(--sm-soft) 25%, var(--sm-soft-hover) 50%, var(--sm-soft) 75%);
			background-size: 200% 100%;
			animation: sm-shimmer 1.4s linear infinite;
		}

		.sm-card.is-loading .sm-title {
			width: 92%;
			min-height: 1.28em;
		}

		.sm-card.is-loading .sm-artist {
			width: 60%;
			min-height: 1.12em;
		}

		.sm-card.is-error .sm-title {
			color: var(--sm-accent);
		}

		@keyframes sm-eq {
			0%,
			100% {
				height: 4px;
			}
			50% {
				height: 14px;
			}
		}

		@keyframes sm-pulse {
			0%,
			100% {
				opacity: 0.24;
			}
			50% {
				opacity: 0.55;
			}
		}

		@keyframes sm-shimmer {
			0% {
				background-position: 200% 0;
			}
			100% {
				background-position: -200% 0;
			}
		}

		@media (max-width: 520px) {
			:host {
				margin: 1.25rem 0;
			}

			.sm-card {
				padding: 0.85rem;
			}

			.sm-stage {
				grid-template-columns: 76px minmax(0, 1fr) 44px;
				gap: 0.7rem;
			}

			.sm-play {
				width: 44px;
				height: 44px;
			}

			.sm-play .sm-icon svg {
				width: 22px;
				height: 22px;
			}

			.sm-title {
				font-size: 0.95rem;
			}

			.sm-eyebrow {
				font-size: 0.5625rem;
			}

			.sm-source {
				display: none;
			}

			.sm-lyrics-scroll {
				max-height: 180px;
			}
		}

		@media (max-width: 360px) {
			.sm-stage {
				grid-template-columns: 64px minmax(0, 1fr) 40px;
				gap: 0.6rem;
			}

			.sm-play {
				width: 40px;
				height: 40px;
			}
		}

		@media (prefers-reduced-motion: reduce) {
			*,
			*::before,
			*::after {
				animation-duration: 0.01ms !important;
				animation-iteration-count: 1 !important;
				transition-duration: 0.01ms !important;
				scroll-behavior: auto !important;
			}
		}
	`;

	const TEMPLATE = `
		<div class="sm-card" part="card">
			<div class="sm-stage">
				<div class="sm-cover-wrap" part="cover">
					<div class="sm-cover-fallback" aria-hidden="true">${ICONS.music}</div>
					<img class="sm-cover" alt="" decoding="async" loading="eager" referrerpolicy="no-referrer" />
					<button class="sm-cover-play" type="button" aria-label="">
						<span class="sm-icon sm-icon-play">${ICONS.play}</span>
						<span class="sm-icon sm-icon-pause is-hidden">${ICONS.pause}</span>
					</button>
				</div>
				<div class="sm-info">
					<div class="sm-eyebrow">
						<span class="sm-dot" aria-hidden="true"></span>
						<span>SINGLE</span>
						<span class="sm-source">Meting</span>
					</div>
					<div class="sm-title" role="heading" aria-level="3"></div>
					<div class="sm-artist"></div>
					<div class="sm-eq" aria-hidden="true"><span></span><span></span><span></span></div>
				</div>
				<button class="sm-play" type="button" aria-label="">
					<span class="sm-icon sm-icon-play">${ICONS.play}</span>
					<span class="sm-icon sm-icon-pause is-hidden">${ICONS.pause}</span>
				</button>
			</div>
			<div class="sm-progress-row">
				<span class="sm-time sm-current">0:00</span>
				<div class="sm-progress" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
					<div class="sm-progress-track"><div class="sm-progress-fill"></div></div>
					<div class="sm-progress-thumb"></div>
				</div>
				<span class="sm-time sm-duration">0:00</span>
			</div>
			<div class="sm-toolbar">
				<button class="sm-lyrics-btn" type="button" aria-expanded="false" aria-controls="sm-lyrics-panel">
					<span class="sm-lyrics-ico">${ICONS.subtitles}</span>
					<span class="sm-lyrics-label">Lyrics</span>
					<span class="sm-chevron">${ICONS.chevron}</span>
				</button>
				<span class="sm-status" role="status" aria-live="polite"></span>
			</div>
			<div class="sm-lyrics" id="sm-lyrics-panel" aria-hidden="true">
				<div class="sm-lyrics-inner">
					<div class="sm-lyrics-scroll" role="listbox" aria-label="Lyrics"></div>
				</div>
			</div>
		</div>
	`;

	function clamp(value, min, max) {
		return Math.min(max, Math.max(min, value));
	}

	function unique(values) {
		const seen = new Set();
		return values.filter((value) => {
			if (!value || seen.has(value)) return false;
			seen.add(value);
			return true;
		});
	}

	function labelsFor(lang) {
		const normalized = String(lang || "").toLowerCase();
		return normalized.startsWith("zh") ? LABELS.zh : LABELS.en;
	}

	function parseList(value) {
		const text = String(value || "").trim();
		if (!text) return [];
		try {
			const parsed = JSON.parse(text);
			if (Array.isArray(parsed)) {
				return parsed.map((item) => String(item).trim()).filter(Boolean);
			}
		} catch {
			// 非 JSON 时按逗号 / 换行拆分，方便在 Markdown 属性里手写。
		}
		return text
			.split(/[\n,]+/)
			.map((item) => item.trim())
			.filter(Boolean);
	}

	function stripQuotes(value) {
		const text = String(value || "").trim();
		if (
			(text.startsWith('"') && text.endsWith('"')) ||
			(text.startsWith("'") && text.endsWith("'"))
		) {
			return text.slice(1, -1).trim();
		}
		return text;
	}

	function normalizeUrl(value) {
		const text = stripQuotes(value);
		if (!text) return "";
		if (text.startsWith("//")) return `https:${text}`;
		if (/^https?:\/\//i.test(text)) return text;
		if (/^data:image\//i.test(text)) return text;
		if (text.startsWith("/")) return text;
		return "";
	}

	function pickUrl(value) {
		if (!value) return "";
		if (Array.isArray(value)) {
			for (const item of value) {
				const url = pickUrl(item);
				if (url) return url;
			}
			return "";
		}
		if (typeof value === "object") {
			return pickUrl(
				value.url ||
					value.src ||
					value.link ||
					value.pic ||
					value.cover ||
					value.image ||
					value.albumPic,
			);
		}
		return normalizeUrl(value);
	}

	function pickText(...values) {
		for (const value of values) {
			if (value === null || value === undefined) continue;
			if (typeof value === "string") {
				const text = value.trim();
				if (text) return text;
				continue;
			}
			if (typeof value === "number") return String(value);
			if (Array.isArray(value)) {
				const joined = value
					.map((item) => pickText(item))
					.filter(Boolean)
					.join(" / ");
				if (joined) return joined;
				continue;
			}
			if (typeof value === "object") {
				const text = pickText(value.name, value.title, value.text, value.id);
				if (text) return text;
			}
		}
		return "";
	}

	function pickLrc(value) {
		if (value === null || value === undefined) return "";
		if (Array.isArray(value)) {
			return value
				.map((item) => pickLrc(item))
				.filter(Boolean)
				.join("\n");
		}
		if (typeof value === "object") {
			return pickLrc(
				value.lrc ||
					value.lyric ||
					value.lyrics ||
					value.url ||
					value.text ||
					value.data,
			);
		}
		return String(value).trim();
	}

	function extractSong(value, depth = 0) {
		if (depth > 4 || value === null || value === undefined) return null;
		if (typeof value === "string") {
			const text = value.trim();
			return /^https?:\/\//i.test(text) ? { url: text } : null;
		}
		if (Array.isArray(value)) {
			for (const item of value) {
				const found = extractSong(item, depth + 1);
				if (found) return found;
			}
			return null;
		}
		if (typeof value !== "object") return null;
		if (
			value.url ||
			value.src ||
			value.title ||
			value.name ||
			value.songname ||
			value.song
		) {
			return value;
		}
		const keys = [
			"data",
			"result",
			"song",
			"songs",
			"list",
			"tracks",
			"playlist",
		];
		for (const key of keys) {
			if (key in value) {
				const found = extractSong(value[key], depth + 1);
				if (found) return found;
			}
		}
		return null;
	}

	function extractIdFromUrl(value) {
		if (!value) return "";
		try {
			return new URL(value, window.location.href).searchParams.get("id") || "";
		} catch {
			return "";
		}
	}

	function formatTime(seconds) {
		if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
		const total = Math.floor(seconds);
		const hours = Math.floor(total / 3600);
		const minutes = Math.floor((total % 3600) / 60);
		const rest = total % 60;
		if (hours > 0) {
			return `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
		}
		return `${minutes}:${String(rest).padStart(2, "0")}`;
	}

	function looksLikeLrc(text) {
		return /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(text);
	}

	function looksLikeBase64(text) {
		return /^[A-Za-z0-9+/=\s]{24,}$/.test(text) && !looksLikeLrc(text);
	}

	function decodeBase64Utf8(value) {
		try {
			const binary = atob(value.replace(/\s+/g, ""));
			const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
			return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
		} catch {
			return "";
		}
	}

	function parseLrc(input) {
		const text = String(input || "")
			.replace(/\r\n?/g, "\n")
			.trim();
		if (!text) return [];

		const timePattern = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
		const timed = [];
		const plain = [];

		for (const rawLine of text.split("\n")) {
			const line = rawLine.trim();
			if (!line) continue;
			if (/^\[(ti|ar|al|by|offset|re|ve|length|au):/i.test(line)) {
				continue;
			}

			const matches = Array.from(line.matchAll(timePattern));
			const content = line.replace(timePattern, "").trim();
			if (!content) continue;

			if (matches.length === 0) {
				plain.push({ time: null, text: content });
				continue;
			}

			for (const match of matches) {
				const minutes = Number.parseInt(match[1], 10);
				const seconds = Number.parseInt(match[2], 10);
				const fraction = match[3] || "";
				const subSecond = fraction
					? Number.parseInt(fraction, 10) /
						(fraction.length === 3 ? 1000 : fraction.length === 2 ? 100 : 10)
					: 0;
				timed.push({
					time: minutes * 60 + seconds + subSecond,
					text: content,
				});
			}
		}

		if (timed.length > 0) {
			return timed.sort((a, b) => a.time - b.time);
		}
		return plain;
	}

	class SingleMusicPlayer extends HTMLElement {
		constructor() {
			super();
			this.attachShadow({ mode: "open" });
			this._mounted = false;
			this._destroyed = false;
			this._abort = null;
			this._audio = null;
			this._refs = null;
			this._song = null;
			this._sources = [];
			this._sourceIndex = 0;
			this._coverSources = [];
			this._coverIndex = 0;
			this._lyrics = [];
			this._lyricEls = [];
			this._lyricStatus = "idle";
			this._lyricToken = 0;
			this._activeLyric = -1;
			this._lyricsOpen = false;
			this._userScrolling = false;
			this._scrollTimer = 0;
			this._lyricsTimer = 0;
			this._wantPlay = false;
			this._error = false;
			this._loading = false;
			this._documentPlayHandler = null;
			this._labels = LABELS.zh;
		}

		connectedCallback() {
			if (this._mounted) return;
			this._mounted = true;
			this._destroyed = false;
			this._readAttributes();
			this._render();
			this._initAudio();
			this._bind();
			this._load();
		}

		disconnectedCallback() {
			this._cleanup();
		}

		_readAttributes() {
			const attribute = (name, fallback = "") => {
				const value = this.getAttribute(name);
				return value === null ? fallback : value;
			};

			const lang =
				attribute("lang") ||
				document.documentElement.lang ||
				navigator.language ||
				"zh";
			this._labels = labelsFor(lang);
			this._songId = (
				attribute("song-id") ||
				attribute("data-song-id") ||
				""
			).trim();
			this._server = (attribute("server") || DEFAULT_SERVER).trim();
			this._api = (attribute("api") || DEFAULT_API).trim();
			this._auth = attribute("auth").trim();
			this._timeout = Math.max(
				3000,
				Number.parseInt(attribute("timeout"), 10) || DEFAULT_TIMEOUT,
			);

			const fallbackAttribute = this.getAttribute("fallback-apis");
			const fallbacks =
				fallbackAttribute === null
					? [DEFAULT_FALLBACK_API]
					: parseList(fallbackAttribute);
			this._fallbackApis = fallbacks;
			this._templates = unique([this._api, ...fallbacks].filter(Boolean));

			this._lyricsEnabled = attribute("lyrics", "true") !== "false";
			this._lyricsOpen =
				this._lyricsEnabled && attribute("lyrics-open", "false") === "true";
			this._loop = attribute("loop", "true") !== "false";
			this._pauseOther = attribute("pause-other-audio", "true") !== "false";

			const volume = Number.parseFloat(attribute("volume", "0.8"));
			this._volume = Number.isFinite(volume) ? clamp(volume, 0, 1) : 0.8;
		}

		_render() {
			const labels = this._labels;
			this.shadowRoot.innerHTML = `<style>${CSS}</style>${TEMPLATE}`;

			const query = (selector) => this.shadowRoot.querySelector(selector);
			this._refs = {
				root: query(".sm-card"),
				cover: query(".sm-cover"),
				coverPlay: query(".sm-cover-play"),
				title: query(".sm-title"),
				artist: query(".sm-artist"),
				play: query(".sm-play"),
				progress: query(".sm-progress"),
				progressFill: query(".sm-progress-fill"),
				progressThumb: query(".sm-progress-thumb"),
				current: query(".sm-current"),
				duration: query(".sm-duration"),
				lyricsBtn: query(".sm-lyrics-btn"),
				lyricsLabel: query(".sm-lyrics-label"),
				lyricsPanel: query(".sm-lyrics"),
				lyricsScroll: query(".sm-lyrics-scroll"),
				status: query(".sm-status"),
			};

			const refs = this._refs;
			refs.lyricsLabel.textContent = labels.lyrics;
			refs.progress.setAttribute("aria-label", labels.progress);
			refs.lyricsScroll.setAttribute("aria-label", labels.lyrics);
			refs.status.textContent = labels.source;
			refs.cover.alt = labels.cover;
			refs.title.textContent = labels.loading;
			refs.artist.textContent = labels.loadingHint;

			if (!this._lyricsEnabled) {
				refs.lyricsBtn.classList.add("is-hidden");
				refs.lyricsPanel.classList.add("is-hidden");
			}

			this._setPlayState(false);
			this._setLyricsOpenUI(this._lyricsOpen);
			if (this._lyricsOpen) {
				this._renderLyrics();
			}
		}

		_initAudio() {
			const audio = new Audio();
			audio.preload = "metadata";
			audio.volume = this._volume;

			audio.addEventListener("play", () => {
				this._wantPlay = true;
				this._pauseOtherAudio();
				this._setPlayState(true);
			});
			audio.addEventListener("pause", () => {
				this._setPlayState(false);
			});
			audio.addEventListener("timeupdate", () => {
				this._updateTime();
				this._syncActiveLyric(false);
			});
			audio.addEventListener("durationchange", () => this._updateTime());
			audio.addEventListener("loadedmetadata", () => this._updateTime());
			audio.addEventListener("ended", () => {
				if (this._loop) {
					audio.currentTime = 0;
					this._playAudio();
				} else {
					this._wantPlay = false;
					this._setPlayState(false);
				}
			});
			audio.addEventListener("error", () => this._onAudioError());
			audio.addEventListener("waiting", () => this._setBuffering(true));
			audio.addEventListener("playing", () => this._setBuffering(false));
			audio.addEventListener("canplay", () => this._setBuffering(false));

			this._audio = audio;
			this._documentPlayHandler = (event) => {
				if (event.target === audio) return;
				if (!audio.paused) {
					this._wantPlay = false;
					audio.pause();
				}
			};
			document.addEventListener("play", this._documentPlayHandler, true);
		}

		_bind() {
			const refs = this._refs;
			const toggle = (event) => {
				event.preventDefault();
				this._togglePlay();
			};

			refs.play.addEventListener("click", toggle);
			refs.coverPlay.addEventListener("click", toggle);

			refs.lyricsBtn.addEventListener("click", () => this._toggleLyrics());

			let dragging = false;
			const seekFromClientX = (clientX) => {
				const rect = refs.progress.getBoundingClientRect();
				if (!rect.width) return;
				const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
				this._seekToRatio(ratio);
			};

			refs.progress.addEventListener("pointerdown", (event) => {
				if (event.button !== undefined && event.button !== 0) return;
				dragging = true;
				if (refs.progress.setPointerCapture) {
					try {
						refs.progress.setPointerCapture(event.pointerId);
					} catch {
						// 某些浏览器在 pointerdown 阶段不允许捕获，忽略即可。
					}
				}
				seekFromClientX(event.clientX);
				event.preventDefault();
			});
			refs.progress.addEventListener("pointermove", (event) => {
				if (!dragging) return;
				seekFromClientX(event.clientX);
			});
			const stopDragging = (event) => {
				if (!dragging) return;
				dragging = false;
				if (refs.progress.releasePointerCapture) {
					try {
						refs.progress.releasePointerCapture(event.pointerId);
					} catch {
						// 忽略未捕获的 pointerId。
					}
				}
			};
			refs.progress.addEventListener("pointerup", stopDragging);
			refs.progress.addEventListener("pointercancel", stopDragging);

			refs.progress.addEventListener("keydown", (event) => {
				if (!this._audio) return;
				const duration = this._audio.duration;
				if (!Number.isFinite(duration) || duration <= 0) return;
				let next = null;
				if (event.key === "ArrowRight" || event.key === "ArrowUp") {
					next = this._audio.currentTime + 5;
				} else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
					next = this._audio.currentTime - 5;
				} else if (event.key === "Home") {
					next = 0;
				} else if (event.key === "End") {
					next = duration;
				}
				if (next === null) return;
				event.preventDefault();
				this._audio.currentTime = clamp(next, 0, duration);
				this._updateTime();
				this._syncActiveLyric(true);
			});

			const markScrolling = () => {
				this._userScrolling = true;
				clearTimeout(this._scrollTimer);
				this._scrollTimer = setTimeout(() => {
					this._userScrolling = false;
					this._syncActiveLyric(true);
				}, 2500);
			};
			refs.lyricsScroll.addEventListener("wheel", markScrolling, {
				passive: true,
			});
			refs.lyricsScroll.addEventListener("touchstart", markScrolling, {
				passive: true,
			});

			refs.cover.addEventListener("load", () => {
				refs.cover.classList.add("is-ready");
				refs.root.classList.remove("is-no-cover");
			});
			refs.cover.addEventListener("error", () => {
				this._nextCover();
			});
		}

		async _load() {
			if (this._destroyed) return;

			this._abort?.abort();
			this._abort = new AbortController();
			this._lyricToken += 1;
			this._error = false;
			this._loading = true;
			this._song = null;
			this._sources = [];
			this._sourceIndex = 0;
			this._coverSources = [];
			this._coverIndex = 0;
			this._lyrics = [];
			this._lyricEls = [];
			this._activeLyric = -1;
			this._lyricStatus = "idle";
			this._wantPlay = false;

			if (this._audio) {
				this._audio.pause();
				this._audio.removeAttribute("src");
				this._audio.load();
			}

			this._resetCover();
			this._setLyricStatus("idle");
			this._renderLyrics();
			this._refs.root.classList.add("is-loading");
			this._refs.root.classList.remove("is-error", "is-ready", "is-playing");
			this._refs.title.textContent = this._labels.loading;
			this._refs.artist.textContent = this._labels.loadingHint;
			this._refs.status.textContent = this._labels.loading;
			this._setControlsDisabled(true);

			if (!this._songId) {
				this._fail(this._labels.missingId);
				return;
			}

			try {
				const song = await this._fetchSong();
				if (this._destroyed) return;
				this._loading = false;
				this._song = song;
				this._applySong(song);
			} catch (error) {
				if (this._destroyed) return;
				console.warn("[single-music-player] failed to load:", error);
				this._fail(this._labels.error);
			}
		}

		async _fetchSong() {
			let lastError = null;

			for (const template of this._templates) {
				const url = this._buildApiUrl(template, "song", this._songId);
				if (!url) continue;
				try {
					const response = await this._request(url);
					const item = extractSong(response.data);
					if (!item) throw new Error("No song object in Meting response");
					const song = this._normalizeSong(item, url);
					if (song.audioSources.length === 0) {
						throw new Error("No playable audio URL in Meting response");
					}
					return song;
				} catch (error) {
					if (this._destroyed) throw error;
					lastError = error;
					console.warn("[single-music-player] API failed:", template, error);
				}
			}

			throw lastError || new Error("All Meting APIs failed");
		}

		_buildApiUrl(template, type, id) {
			if (!template) return "";
			const hasTypePlaceholder = /:type\b/.test(template);
			let url = template
				.replace(/:server\b/g, encodeURIComponent(this._server))
				.replace(/:type\b/g, type)
				.replace(/:id\b/g, encodeURIComponent(id))
				.replace(/:r\b/g, String(Math.random()))
				.replace(/:auth\b/g, encodeURIComponent(this._auth || ""));

			if (!hasTypePlaceholder && type !== "song") {
				return "";
			}
			if (this._auth && !url.includes("auth=") && !/:auth\b/.test(template)) {
				url += `${url.includes("?") ? "&" : "?"}auth=${encodeURIComponent(this._auth)}`;
			}
			return url;
		}

		_normalizeSong(item, sourceUrl) {
			const title = pickText(item.title, item.name, item.songname, item.song);
			const artist = pickText(
				item.author,
				item.artist,
				item.singer,
				item.artists,
				item.artistName,
			);
			const audio = pickUrl(item.url, item.src, item.link, item.audio);
			const pic = pickUrl(
				item.pic,
				item.cover,
				item.image,
				item.albumPic,
				item.picUrl,
			);
			const lrc = pickLrc(item.lrc, item.lyric, item.lyrics, item.lyricUrl);
			const songId =
				pickText(item.id, item.songId, item.song_id, item.mid) || this._songId;
			const coverId = extractIdFromUrl(pic) || songId;

			const audioSources = unique([
				audio,
				...this._templates.map((template) =>
					this._buildApiUrl(template, "url", songId),
				),
			]).slice(0, MAX_SOURCES);

			const coverSources = unique([
				pic,
				...this._templates.map((template) =>
					this._buildApiUrl(template, "pic", coverId),
				),
			]).slice(0, MAX_SOURCES);

			let lyricSource = lrc;
			if (!lyricSource) {
				for (const template of this._templates) {
					const url = this._buildApiUrl(template, "lrc", songId);
					if (url) {
						lyricSource = url;
						break;
					}
				}
			}

			return {
				title,
				artist,
				audioSources,
				coverSources,
				lyricSource,
				sourceUrl,
			};
		}

		async _request(url) {
			if (!url) throw new Error("Empty request URL");
			const controller = new AbortController();
			const abort = () => controller.abort();
			if (this._abort) {
				this._abort.signal.addEventListener("abort", abort, { once: true });
			}
			const timer = setTimeout(() => controller.abort(), this._timeout);

			try {
				const response = await fetch(url, {
					cache: "no-store",
					credentials: "omit",
					mode: "cors",
					signal: controller.signal,
				});
				if (!response.ok) {
					throw new Error(`HTTP ${response.status}`);
				}
				const text = await response.text();
				let data = text;
				try {
					data = JSON.parse(text);
				} catch {
					// 歌词接口通常直接返回 text/plain，不是 JSON 也没关系。
				}
				return { data, text, response };
			} finally {
				clearTimeout(timer);
				this._abort?.signal.removeEventListener("abort", abort);
			}
		}

		_applySong(song) {
			const labels = this._labels;
			this._refs.title.textContent = song.title || labels.unknownTitle;
			this._refs.title.title = this._refs.title.textContent;
			this._refs.artist.textContent = song.artist || labels.unknownArtist;
			this._refs.artist.title = this._refs.artist.textContent;
			this._refs.cover.alt = song.title
				? `${labels.cover}: ${song.title}`
				: labels.cover;

			this._coverSources = song.coverSources;
			this._coverIndex = 0;
			if (this._coverSources.length > 0) {
				this._setCover(0);
			} else {
				this._noCover();
			}

			this._sources = song.audioSources;
			this._sourceIndex = 0;
			if (this._sources.length === 0) {
				this._fail(labels.audioError);
				return;
			}

			this._setAudioSource(0, false);
			this._updateTime();
			this._setPlayState(false);
			this._refs.root.classList.remove("is-loading", "is-error");
			this._refs.root.classList.add("is-ready");
			this._refs.status.textContent = labels.ready;
			this._setControlsDisabled(false);

			if (this._lyricsEnabled) {
				this._loadLyrics(song);
			} else {
				this._setLyricStatus("none");
			}
		}

		async _loadLyrics(song) {
			if (!this._lyricsEnabled || !song.lyricSource) {
				this._setLyricStatus("none");
				return;
			}

			const token = ++this._lyricToken;
			this._setLyricStatus("loading");

			try {
				const text = await this._resolveLyricSource(song.lyricSource);
				if (this._destroyed || token !== this._lyricToken) return;
				const lines = parseLrc(text);
				this._lyrics = lines;
				this._setLyricStatus(lines.length > 0 ? "loaded" : "none");
				if (lines.length > 0) this._syncActiveLyric(true);
			} catch (error) {
				if (this._destroyed || token !== this._lyricToken) return;
				console.warn("[single-music-player] failed to load lyrics:", error);
				this._lyrics = [];
				this._setLyricStatus("failed");
			}
		}

		async _resolveLyricSource(source, depth = 0) {
			if (depth > 3 || source === null || source === undefined) return "";

			if (typeof source === "object") {
				return this._resolveLyricSource(pickLrc(source), depth + 1);
			}

			const text = stripQuotes(source);
			if (!text) return "";

			if (text.startsWith("{") || text.startsWith("[")) {
				try {
					const parsed = JSON.parse(text);
					const nested = pickLrc(parsed);
					if (nested && nested !== text) {
						return this._resolveLyricSource(nested, depth + 1);
					}
				} catch {
					// 普通 LRC 以 [00:00] 开头，JSON.parse 失败是正常情况。
				}
			}

			if (looksLikeLrc(text) || text.includes("\n")) {
				return text;
			}

			const url = normalizeUrl(text);
			if (url) {
				const response = await this._request(url);
				if (this._destroyed) return "";
				if (typeof response.data === "string") {
					return this._resolveLyricSource(response.data, depth + 1);
				}
				if (response.data && typeof response.data === "object") {
					return this._resolveLyricSource(pickLrc(response.data), depth + 1);
				}
				return "";
			}

			if (looksLikeBase64(text)) {
				const decoded = decodeBase64Utf8(text);
				if (decoded && (looksLikeLrc(decoded) || decoded.includes("\n"))) {
					return decoded;
				}
			}

			return text;
		}

		_setAudioSource(index, autoplay) {
			if (!this._audio) return;
			const source = this._sources[index];
			if (!source) return;
			this._sourceIndex = index;
			this._audio.src = source;
			this._audio.load();
			if (autoplay) this._playAudio();
		}

		_playAudio() {
			if (!this._audio || !this._sources.length) return;
			if (this._audio.ended) this._audio.currentTime = 0;
			this._wantPlay = true;
			let promise;
			try {
				promise = this._audio.play();
			} catch (error) {
				this._onAudioError(error);
				return;
			}
			if (promise && typeof promise.catch === "function") {
				promise.catch((error) => {
					if (error && error.name === "AbortError") return;
					if (error && error.name === "NotAllowedError") {
						this._wantPlay = false;
						return;
					}
					this._onAudioError(error);
				});
			}
		}

		_togglePlay() {
			if (this._loading) return;
			if (this._error) {
				this._load();
				return;
			}
			if (!this._song || !this._audio) return;
			if (this._audio.paused) {
				this._playAudio();
			} else {
				this._wantPlay = false;
				this._audio.pause();
			}
		}

		_onAudioError() {
			if (this._destroyed || this._loading || !this._sources.length) return;
			if (this._sourceIndex < this._sources.length - 1) {
				const shouldPlay = this._wantPlay;
				this._sourceIndex += 1;
				this._setAudioSource(this._sourceIndex, shouldPlay);
				return;
			}
			this._wantPlay = false;
			this._fail(
				this._labels.audioError,
				this._song?.title || this._labels.retryHint,
			);
		}

		_pauseOtherAudio() {
			if (!this._pauseOther) return;
			try {
				const manager = window.__fireflyMusic;
				if (
					manager &&
					typeof manager.getState === "function" &&
					manager.getState().isPlaying &&
					typeof manager.togglePlay === "function"
				) {
					manager.togglePlay();
				}
			} catch {
				// 全局播放器未初始化或接口变化时忽略，反正下面还会直接 pause 其它 audio。
			}
			document.querySelectorAll("audio").forEach((element) => {
				if (element !== this._audio) element.pause();
			});
		}

		_setPlayState(playing) {
			if (!this._refs) return;
			const labels = this._labels;
			this._refs.root.classList.toggle("is-playing", playing);
			for (const button of [this._refs.play, this._refs.coverPlay]) {
				if (!button) continue;
				button.setAttribute("aria-label", playing ? labels.pause : labels.play);
				button.title = playing ? labels.pause : labels.play;
				const playIcon = button.querySelector(".sm-icon-play");
				const pauseIcon = button.querySelector(".sm-icon-pause");
				if (playIcon) playIcon.classList.toggle("is-hidden", playing);
				if (pauseIcon) pauseIcon.classList.toggle("is-hidden", !playing);
			}
		}

		_setBuffering(buffering) {
			if (!this._refs) return;
			this._refs.root.classList.toggle("is-buffering", buffering);
		}

		_setControlsDisabled(disabled) {
			if (!this._refs) return;
			this._refs.play.disabled = disabled;
			this._refs.coverPlay.disabled = disabled;
			this._refs.progress.classList.toggle("is-disabled", disabled);
			this._refs.progress.setAttribute("aria-disabled", String(disabled));
			this._refs.progress.tabIndex = disabled ? -1 : 0;
		}

		_setLyricsOpenUI(open) {
			if (!this._refs) return;
			const actualOpen = this._lyricsEnabled && open;
			this._refs.root.classList.toggle("is-lyrics-open", actualOpen);
			this._refs.lyricsBtn.setAttribute("aria-expanded", String(actualOpen));
			this._refs.lyricsPanel.setAttribute("aria-hidden", String(!actualOpen));
			this._refs.lyricsScroll.inert = !actualOpen;
			if (!actualOpen && this.shadowRoot.activeElement) {
				if (this._refs.lyricsPanel.contains(this.shadowRoot.activeElement)) {
					this._refs.lyricsBtn.focus();
				}
			}
		}

		_toggleLyrics() {
			if (!this._lyricsEnabled) return;
			this._lyricsOpen = !this._lyricsOpen;
			this._setLyricsOpenUI(this._lyricsOpen);
			if (this._lyricsOpen) {
				this._renderLyrics();
				clearTimeout(this._lyricsTimer);
				this._lyricsTimer = setTimeout(() => {
					if (this._lyricsOpen) this._syncActiveLyric(true);
				}, 320);
			}
		}

		_setLyricStatus(status) {
			this._lyricStatus = status;
			if (this._lyricsOpen) {
				this._renderLyrics();
				if (status === "loaded") {
					requestAnimationFrame(() => this._syncActiveLyric(true));
				}
			}
		}

		_renderLyrics() {
			if (!this._refs || !this._lyricsEnabled) return;
			const container = this._refs.lyricsScroll;
			container.innerHTML = "";
			this._lyricEls = [];
			this._activeLyric = -1;

			if (this._lyricStatus === "idle" || this._lyricStatus === "loading") {
				this._appendLyricsMessage(this._labels.loadingLyrics);
				return;
			}
			if (this._lyricStatus === "failed") {
				this._appendLyricsMessage(this._labels.failedLyrics);
				return;
			}
			if (this._lyricStatus === "none" || this._lyrics.length === 0) {
				this._appendLyricsMessage(this._labels.noLyrics);
				return;
			}

			const fragment = document.createDocumentFragment();
			const hasTimed = this._lyrics.some(
				(line) => typeof line.time === "number",
			);

			for (const line of this._lyrics) {
				const element = document.createElement("div");
				element.className = "sm-lyric-line";
				element.textContent = line.text;

				if (typeof line.time === "number") {
					element.setAttribute("role", "option");
					element.setAttribute("aria-selected", "false");
					element.tabIndex = 0;
					const seek = () => {
						if (!this._audio) return;
						const duration = this._audio.duration;
						if (!Number.isFinite(duration)) return;
						this._audio.currentTime = clamp(line.time, 0, duration);
						this._updateTime();
						this._syncActiveLyric(true);
					};
					element.addEventListener("click", seek);
					element.addEventListener("keydown", (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							seek();
						}
					});
				} else {
					element.classList.add("is-plain");
				}

				if (!hasTimed) element.classList.add("is-plain");
				fragment.appendChild(element);
				this._lyricEls.push(element);
			}

			container.appendChild(fragment);
			requestAnimationFrame(() => this._syncActiveLyric(true));
		}

		_appendLyricsMessage(message) {
			const element = document.createElement("div");
			element.className = "sm-lyrics-empty";
			element.textContent = message;
			this._refs.lyricsScroll.appendChild(element);
		}

		_syncActiveLyric(force) {
			if (this._lyricStatus !== "loaded" || !this._refs) return;
			const currentTime = this._audio ? this._audio.currentTime : 0;
			let index = -1;

			for (let i = 0; i < this._lyrics.length; i += 1) {
				const time = this._lyrics[i].time;
				if (typeof time !== "number") continue;
				if (currentTime + 0.05 >= time) {
					index = i;
				} else {
					break;
				}
			}

			if (index === this._activeLyric && !force) return;
			this._activeLyric = index;

			for (let i = 0; i < this._lyricEls.length; i += 1) {
				const active = i === index;
				this._lyricEls[i].classList.toggle("is-active", active);
				this._lyricEls[i].setAttribute("aria-selected", String(active));
			}

			if (index < 0 && force && this._refs.lyricsScroll) {
				this._refs.lyricsScroll.scrollTop = 0;
				return;
			}
			if (index >= 0 && this._lyricsOpen && !this._userScrolling) {
				this._scrollToLyric(index);
			}
		}

		_scrollToLyric(index) {
			if (!this._refs) return;
			const container = this._refs.lyricsScroll;
			const line = this._lyricEls[index];
			if (!container || !line) return;

			const containerRect = container.getBoundingClientRect();
			const lineRect = line.getBoundingClientRect();
			if (containerRect.height <= 0) return;

			const target =
				container.scrollTop +
				(lineRect.top - containerRect.top) -
				(containerRect.height - lineRect.height) / 2;
			const reduceMotion =
				window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
				false;
			container.scrollTo({
				top: Math.max(0, target),
				behavior: reduceMotion ? "auto" : "smooth",
			});
		}

		_updateTime() {
			if (!this._refs) return;
			const audio = this._audio;
			const duration =
				audio && Number.isFinite(audio.duration) ? audio.duration : 0;
			const currentTime =
				audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
			const percent =
				duration > 0 ? clamp((currentTime / duration) * 100, 0, 100) : 0;

			this._refs.current.textContent = formatTime(currentTime);
			this._refs.duration.textContent = formatTime(duration);
			this._refs.progressFill.style.width = `${percent}%`;
			this._refs.progressThumb.style.left = `${percent}%`;
			this._refs.progress.setAttribute(
				"aria-valuenow",
				String(Math.round(percent)),
			);
			this._refs.progress.setAttribute(
				"aria-valuetext",
				`${formatTime(currentTime)} / ${formatTime(duration)}`,
			);
		}

		_seekToRatio(ratio) {
			if (!this._audio) return;
			const duration = this._audio.duration;
			if (!Number.isFinite(duration) || duration <= 0) return;
			this._audio.currentTime = clamp(ratio, 0, 1) * duration;
			this._updateTime();
			this._syncActiveLyric(true);
		}

		_setCover(index) {
			if (!this._refs) return;
			const source = this._coverSources[index];
			if (!source) {
				this._noCover();
				return;
			}
			this._coverIndex = index;
			this._refs.cover.classList.remove("is-ready");
			this._refs.cover.src = source;
			this._refs.root.classList.remove("is-no-cover");
		}

		_nextCover() {
			if (this._coverIndex + 1 < this._coverSources.length) {
				this._setCover(this._coverIndex + 1);
				return;
			}
			this._noCover();
		}

		_noCover() {
			if (!this._refs) return;
			this._refs.cover.removeAttribute("src");
			this._refs.cover.classList.remove("is-ready");
			this._refs.root.classList.add("is-no-cover");
		}

		_resetCover() {
			this._coverSources = [];
			this._coverIndex = 0;
			this._noCover();
		}

		_fail(message, detail) {
			if (!this._refs) return;
			this._loading = false;
			this._error = true;
			this._wantPlay = false;
			this._refs.root.classList.remove("is-loading", "is-ready", "is-playing");
			this._refs.root.classList.add("is-error");
			this._refs.title.textContent = message || this._labels.error;
			this._refs.title.title = this._refs.title.textContent;
			this._refs.artist.textContent = detail || this._labels.retryHint;
			this._refs.artist.title = this._refs.artist.textContent;
			this._refs.status.textContent = message || this._labels.error;
			this._setControlsDisabled(false);
			this._setPlayState(false);
		}

		_cleanup() {
			this._destroyed = true;
			this._mounted = false;
			if (this._abort) {
				this._abort.abort();
				this._abort = null;
			}
			clearTimeout(this._scrollTimer);
			clearTimeout(this._lyricsTimer);
			if (this._documentPlayHandler) {
				document.removeEventListener("play", this._documentPlayHandler, true);
				this._documentPlayHandler = null;
			}
			if (this._audio) {
				this._audio.pause();
				this._audio.removeAttribute("src");
				this._audio.load();
				this._audio = null;
			}
		}
	}

	customElements.define("single-music-player", SingleMusicPlayer);
})();
