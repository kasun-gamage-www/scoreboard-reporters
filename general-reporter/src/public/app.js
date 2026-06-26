const refreshButton = document.querySelector('#refresh');
const themeToggleButton = document.querySelector('#theme-toggle');
const clearFeedsButton = document.querySelector('#clear-feeds');
const statusNode = document.querySelector('#status');
const feedsNode = document.querySelector('#feeds');
const lookbackAmountNode = document.querySelector('#lookback-amount');
const lookbackUnitNode = document.querySelector('#lookback-unit');
const summaryNode = document.querySelector('#summary');
const messagesNode = document.querySelector('#messages');
const storiesNode = document.querySelector('#stories');
const refreshArticlesButton = document.querySelector('#refresh-articles');
const articleCountNode = document.querySelector('#article-count');
const articleListNode = document.querySelector('#article-list');
const articlePreviewNode = document.querySelector('#article-preview');
const mergeArticlesButton = document.querySelector('#merge-articles');
const openEditorButton = document.querySelector('#open-editor');
const mergeTitleNode = document.querySelector('#merge-title');
const mergeStatusNode = document.querySelector('#merge-status');
const editorFileNode = document.querySelector('#editor-file');
const editorTitleNode = document.querySelector('#editor-title');
const markdownEditorNode = document.querySelector('#markdown-editor');
const saveDraftButton = document.querySelector('#save-draft');
const saveEditorButton = document.querySelector('#save-editor');
const editorStatusNode = document.querySelector('#editor-status');
const markdownToolbarNode = document.querySelector('.markdown-toolbar');
const publishFileNode = document.querySelector('#publish-file');
const publishTitleNode = document.querySelector('#publish-title');
const publishAuthorNode = document.querySelector('#publish-author');
const publishSportNode = document.querySelector('#publish-sport');
const publishCategoryNode = document.querySelector('#publish-category');
const publishStatusSelectNode = document.querySelector('#publish-status-select');
const publishSummaryNode = document.querySelector('#publish-summary');
const publishArticleButton = document.querySelector('#publish-article');
const publishStatusNode = document.querySelector('#publish-status');
const tabButtons = [...document.querySelectorAll('.tab')];
const tabPanels = [...document.querySelectorAll('.tab-panel')];
const lookbackDefaults = {
  hours: 24,
  days: 3,
  weeks: 1
};
let currentStories = [];
let extractedArticles = [];
const selectedArticleFiles = new Set();
let articlesLoaded = false;
let activeEditorFileName = '';
let isSyncingTitle = false;

themeToggleButton.addEventListener('click', toggleTheme);
refreshButton.addEventListener('click', loadNews);
refreshArticlesButton.addEventListener('click', loadArticles);
mergeArticlesButton.addEventListener('click', mergeSelectedArticles);
openEditorButton.addEventListener('click', openSelectedArticleInEditor);
saveDraftButton.addEventListener('click', saveDraftArticle);
saveEditorButton.addEventListener('click', saveEditedArticle);
publishArticleButton.addEventListener('click', publishArticle);
markdownEditorNode.addEventListener('input', () => {
  editorStatusNode.textContent = '';
  publishStatusNode.textContent = '';
});
editorTitleNode.addEventListener('input', () => {
  editorStatusNode.textContent = '';
  syncEditableTitle(editorTitleNode, publishTitleNode);
});
publishTitleNode.addEventListener('input', () => {
  publishStatusNode.textContent = '';
  syncEditableTitle(publishTitleNode, editorTitleNode);
});
[publishAuthorNode, publishSportNode, publishCategoryNode, publishStatusSelectNode, publishSummaryNode].forEach((node) => {
  node.addEventListener('input', () => {
    publishStatusNode.textContent = '';
  });
});
markdownToolbarNode.addEventListener('click', handleMarkdownCommand);
clearFeedsButton.addEventListener('click', () => {
  feedsNode.value = '';
  loadNews();
});
lookbackUnitNode.addEventListener('change', () => {
  lookbackAmountNode.value = String(lookbackDefaults[lookbackUnitNode.value] || 24);
});
storiesNode.addEventListener('click', handleStoryClick);
articleListNode.addEventListener('change', handleArticleSelection);
tabButtons.forEach((button) => {
  button.addEventListener('click', () => showTab(button.dataset.tab));
});

syncThemeToggle();
loadNews();

function toggleTheme() {
  const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';

  document.documentElement.dataset.theme = nextTheme;
  localStorage.setItem('theme', nextTheme);
  syncThemeToggle();
}

function syncThemeToggle() {
  const isDark = document.documentElement.dataset.theme === 'dark';

  themeToggleButton.textContent = isDark ? 'Light' : 'Dark';
  themeToggleButton.setAttribute('aria-pressed', String(isDark));
  themeToggleButton.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
}

function showTab(tabName) {
  tabButtons.forEach((button) => {
    const isActive = button.dataset.tab === tabName;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
  });

  tabPanels.forEach((panel) => {
    const isActive = panel.dataset.panel === tabName;
    panel.classList.toggle('is-active', isActive);
    panel.hidden = !isActive;
  });

  if (tabName === 'analyze' && !articlesLoaded) {
    loadArticles();
  }
}

async function loadNews() {
  const feedQuery = feedsNode.value.trim();
  const params = new URLSearchParams();
  const lookback = readLookback();

  params.set('lookback', lookback);

  if (feedQuery) {
    params.set('feeds', feedQuery);
  }

  setLoading(true);
  messagesNode.replaceChildren();
  storiesNode.replaceChildren();

  try {
    const response = await fetch(`/api/news?${params}`);
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    renderSummary(payload);
    renderMessages(payload);
    renderStories(payload.stories || [], payload.lookback?.label);
  } catch (error) {
    summaryNode.replaceChildren();
    messagesNode.innerHTML = `<div class="error">Unable to load news: ${escapeHtml(error.message)}</div>`;
  } finally {
    setLoading(false);
  }
}

function setLoading(isLoading) {
  refreshButton.disabled = isLoading;
  clearFeedsButton.disabled = isLoading;
  lookbackAmountNode.disabled = isLoading;
  lookbackUnitNode.disabled = isLoading;
  statusNode.textContent = isLoading ? 'Loading...' : '';
}

function renderSummary(payload) {
  const since = payload.since ? new Date(payload.since).toLocaleString() : 'Unknown';
  summaryNode.innerHTML = [
    metric(payload.stories?.length || 0, 'stories found'),
    metric(payload.feeds?.length || 0, 'feeds checked'),
    metric(payload.lookback?.label || summaryLookbackLabel(), 'scraping time'),
    metric(since, 'since')
  ].join('');
}

function renderMessages(payload) {
  if (payload.failedFeeds?.length) {
    messagesNode.innerHTML = `<div class="error">${payload.failedFeeds
      .map((feed) => `${escapeHtml(feed.url)}: ${escapeHtml(feed.error)}`)
      .join('<br>')}</div>`;
    return;
  }

  messagesNode.replaceChildren();
}

function renderStories(stories, lookbackLabel = summaryLookbackLabel()) {
  currentStories = stories;

  if (!stories.length) {
    storiesNode.innerHTML = `<div class="empty">No UAE sports stories found in the last ${escapeHtml(lookbackLabel)}.</div>`;
    return;
  }

  storiesNode.innerHTML = stories.map(renderStory).join('');
}

function readLookback() {
  const amount = Math.max(1, Math.floor(Number(lookbackAmountNode.value) || 24));

  lookbackAmountNode.value = String(amount);
  return `${amount} ${lookbackUnitNode.value}`;
}

function summaryLookbackLabel() {
  const amount = lookbackAmountNode.value || '24';
  const unit = lookbackUnitNode.value;
  const singular = unit.replace(/s$/, '');

  return `${amount} ${Number(amount) === 1 ? singular : unit}`;
}

function renderStory(story, index) {
  const published = story.pubDate ? new Date(story.pubDate).toLocaleString() : 'Unknown time';
  const source = story.source ? `<span>${escapeHtml(story.source)}</span>` : '';
  const description = story.description ? `<p class="description">${escapeHtml(story.description)}</p>` : '';

  return `<article class="story">
    <div class="story-heading">
      <h2><a href="${escapeAttribute(story.link)}" target="_blank" rel="noreferrer">${escapeHtml(story.title)}</a></h2>
      <button class="extract-button" type="button" data-story-index="${index}">Extract</button>
    </div>
    <div class="meta"><span>${escapeHtml(published)}</span>${source}</div>
    ${description}
    <p class="extract-status" role="status"></p>
  </article>`;
}

async function handleStoryClick(event) {
  const button = event.target.closest('.extract-button');

  if (!button) {
    return;
  }

  const story = currentStories[Number(button.dataset.storyIndex)];
  const article = button.closest('.story');
  const status = article.querySelector('.extract-status');

  button.disabled = true;
  status.textContent = 'Extracting...';
  status.className = 'extract-status';

  try {
    const response = await fetch('/api/extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: story.title,
        url: story.link
      })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    status.textContent = `Saved to ${payload.fileName}`;
    articlesLoaded = false;
  } catch (error) {
    status.textContent = `Unable to extract: ${error.message}`;
    status.classList.add('extract-status-error');
  } finally {
    button.disabled = false;
  }
}

async function loadArticles() {
  setArticlesLoading(true);
  mergeStatusNode.textContent = '';

  try {
    const response = await fetch('/api/articles');
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    extractedArticles = payload.articles || [];
    articlesLoaded = true;
    selectedArticleFiles.clear();
    renderArticleLibrary();
  } catch (error) {
    articleCountNode.textContent = 'Unable to load extracted articles.';
    articleListNode.innerHTML = `<div class="error">Unable to load extracted articles: ${escapeHtml(error.message)}</div>`;
    articlePreviewNode.replaceChildren();
  } finally {
    setArticlesLoading(false);
  }
}

function setArticlesLoading(isLoading) {
  refreshArticlesButton.disabled = isLoading;
  mergeArticlesButton.disabled = isLoading || selectedArticleFiles.size < 2;
  openEditorButton.disabled = isLoading || selectedArticleFiles.size !== 1;
  articleCountNode.textContent = isLoading ? 'Loading extracted article text...' : articleCountNode.textContent;
}

function renderArticleLibrary() {
  if (!extractedArticles.length) {
    articleCountNode.textContent = 'No extracted articles yet.';
    articleListNode.innerHTML = '<div class="empty">Extract stories from the Scrape tab to analyze them here.</div>';
    articlePreviewNode.replaceChildren();
    updateMergeControls();
    return;
  }

  articleCountNode.textContent = `${extractedArticles.length} extracted ${extractedArticles.length === 1 ? 'article' : 'articles'}`;
  articleListNode.innerHTML = extractedArticles.map(renderArticleListItem).join('');
  articlePreviewNode.innerHTML = extractedArticles.map(renderArticlePreview).join('');
  updateMergeControls();
}

function renderArticleListItem(article) {
  const extracted = article.extracted ? new Date(article.extracted).toLocaleString() : 'Unknown extraction time';
  const checked = selectedArticleFiles.has(article.fileName) ? ' checked' : '';

  return `<label class="article-option">
    <input type="checkbox" value="${escapeAttribute(article.fileName)}"${checked}>
    <span>
      <strong>${escapeHtml(article.title)}</strong>
      <small>${escapeHtml(extracted)} - ${escapeHtml(String(article.wordCount || 0))} words</small>
    </span>
  </label>`;
}

function renderArticlePreview(article) {
  const isUrl = /^https?:\/\//i.test(article.source || '');
  const source = isUrl
    ? `<a href="${escapeAttribute(article.source)}" target="_blank" rel="noreferrer">${escapeHtml(article.source)}</a>`
    : article.source
      ? `<span>${escapeHtml(article.source)}</span>`
    : '<span>No source captured</span>';
  const selected = selectedArticleFiles.has(article.fileName) ? ' is-selected' : '';

  return `<article class="article-text${selected}" data-file-name="${escapeAttribute(article.fileName)}">
    <div class="article-text-heading">
      <div>
        <h3>${escapeHtml(article.title)}</h3>
        <div class="meta">${source}<span>${escapeHtml(String(article.wordCount || 0))} words</span></div>
      </div>
    </div>
    <pre>${escapeHtml(article.content || 'No article text found in this file.')}</pre>
  </article>`;
}

function handleArticleSelection(event) {
  const checkbox = event.target.closest('.article-option input[type="checkbox"]');

  if (!checkbox) {
    return;
  }

  if (checkbox.checked) {
    selectedArticleFiles.add(checkbox.value);
  } else {
    selectedArticleFiles.delete(checkbox.value);
  }

  updateMergeControls();
  updateArticlePreviewSelection();
}

function updateMergeControls() {
  const selectedCount = selectedArticleFiles.size;
  mergeArticlesButton.disabled = selectedCount < 2;
  mergeArticlesButton.textContent = selectedCount < 2 ? 'Merge Selected' : `Merge ${selectedCount} Articles`;
  openEditorButton.disabled = selectedCount !== 1;
}

function updateArticlePreviewSelection() {
  articlePreviewNode.querySelectorAll('.article-text').forEach((article) => {
    article.classList.toggle('is-selected', selectedArticleFiles.has(article.dataset.fileName));
  });
}

async function mergeSelectedArticles() {
  const fileNames = [...selectedArticleFiles];

  if (fileNames.length < 2) {
    return;
  }

  mergeArticlesButton.disabled = true;
  refreshArticlesButton.disabled = true;
  mergeStatusNode.textContent = 'Merging selected articles...';
  mergeStatusNode.className = 'extract-status';

  try {
    const response = await fetch('/api/articles/merge', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        fileNames,
        title: mergeTitleNode.value
      })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    mergeTitleNode.value = '';
    await loadArticles();
    mergeStatusNode.textContent = `Merged ${payload.mergedCount} articles into ${payload.fileName}`;
  } catch (error) {
    mergeStatusNode.textContent = `Unable to merge: ${error.message}`;
    mergeStatusNode.classList.add('extract-status-error');
  } finally {
    refreshArticlesButton.disabled = false;
    updateMergeControls();
  }
}

function openSelectedArticleInEditor() {
  if (selectedArticleFiles.size !== 1) {
    return;
  }

  const fileName = [...selectedArticleFiles][0];
  const article = extractedArticles.find((item) => item.fileName === fileName);

  if (!article) {
    return;
  }

  activeEditorFileName = article.fileName;
  editorTitleNode.value = article.title || '';
  publishTitleNode.value = article.title || '';
  publishSportNode.value = '';
  publishCategoryNode.value = 'NEWS';
  publishStatusSelectNode.value = 'PUBLISHED';
  publishSummaryNode.value = '';
  markdownEditorNode.value = article.content || '';
  editorFileNode.textContent = article.fileName;
  publishFileNode.textContent = article.fileName;
  editorTitleNode.disabled = false;
  publishTitleNode.disabled = false;
  publishAuthorNode.disabled = false;
  publishSportNode.disabled = false;
  publishCategoryNode.disabled = false;
  publishStatusSelectNode.disabled = false;
  publishSummaryNode.disabled = false;
  publishArticleButton.disabled = false;
  markdownEditorNode.disabled = false;
  saveDraftButton.disabled = false;
  saveEditorButton.disabled = false;
  editorStatusNode.textContent = '';
  publishStatusNode.textContent = '';
  showTab('edit');
  markdownEditorNode.focus();
}

async function saveEditedArticle() {
  if (!activeEditorFileName) {
    return;
  }

  saveEditorButton.disabled = true;
  editorStatusNode.textContent = 'Saving...';

  try {
    const response = await fetch('/api/articles', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        fileName: activeEditorFileName,
        title: editorTitleNode.value,
        content: markdownEditorNode.value
      })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    const index = extractedArticles.findIndex((item) => item.fileName === activeEditorFileName);

    if (index !== -1) {
      extractedArticles[index] = payload.article;
      renderArticleLibrary();
      selectedArticleFiles.add(activeEditorFileName);
      updateMergeControls();
      updateArticlePreviewSelection();
    }

    editorStatusNode.textContent = 'Saved.';
  } catch (error) {
    editorStatusNode.textContent = `Unable to save: ${error.message}`;
  } finally {
    saveEditorButton.disabled = false;
  }
}

async function saveDraftArticle() {
  if (!activeEditorFileName) {
    return;
  }

  saveDraftButton.disabled = true;
  editorStatusNode.textContent = 'Saving draft...';

  try {
    const response = await fetch('/api/articles/draft', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sourceFileName: activeEditorFileName,
        title: editorTitleNode.value,
        content: markdownEditorNode.value
      })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    editorStatusNode.textContent = `Draft saved to edited/${payload.draft.fileName}`;
  } catch (error) {
    editorStatusNode.textContent = `Unable to save draft: ${error.message}`;
  } finally {
    saveDraftButton.disabled = false;
  }
}

async function publishArticle() {
  if (!activeEditorFileName) {
    return;
  }

  publishArticleButton.disabled = true;
  publishStatusNode.textContent = 'Publishing...';
  publishStatusNode.className = 'status';

  try {
    const response = await fetch('/api/articles/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: publishTitleNode.value,
        author: publishAuthorNode.value,
        content: markdownEditorNode.value,
        sport: publishSportNode.value,
        category: publishCategoryNode.value,
        status: publishStatusSelectNode.value,
        summary: publishSummaryNode.value
      })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    publishStatusNode.textContent = 'Published.';
  } catch (error) {
    publishStatusNode.textContent = `Unable to publish: ${error.message}`;
    publishStatusNode.classList.add('extract-status-error');
  } finally {
    publishArticleButton.disabled = false;
  }
}

function syncEditableTitle(sourceNode, targetNode) {
  if (isSyncingTitle) {
    return;
  }

  isSyncingTitle = true;
  targetNode.value = sourceNode.value;
  isSyncingTitle = false;
}

function handleMarkdownCommand(event) {
  const button = event.target.closest('[data-md]');

  if (!button || markdownEditorNode.disabled) {
    return;
  }

  const command = button.dataset.md;
  const start = markdownEditorNode.selectionStart;
  const end = markdownEditorNode.selectionEnd;
  const selected = markdownEditorNode.value.slice(start, end);
  const fallback = selected || commandLabel(command);
  const replacement = formatMarkdown(command, fallback);

  markdownEditorNode.setRangeText(replacement, start, end, 'select');
  markdownEditorNode.focus();
  editorStatusNode.textContent = '';
}

function commandLabel(command) {
  return {
    heading: 'Heading',
    bold: 'bold text',
    italic: 'italic text',
    quote: 'quoted text',
    bullet: 'list item',
    number: 'list item',
    link: 'link text',
    clear: ''
  }[command] || '';
}

function formatMarkdown(command, value) {
  const lines = value.split('\n');

  if (command === 'heading') {
    return lines.map((line) => line.startsWith('## ') ? line : `## ${line}`).join('\n');
  }

  if (command === 'bold') {
    return `**${value}**`;
  }

  if (command === 'italic') {
    return `*${value}*`;
  }

  if (command === 'quote') {
    return lines.map((line) => line.startsWith('> ') ? line : `> ${line}`).join('\n');
  }

  if (command === 'bullet') {
    return lines.map((line) => line.startsWith('- ') ? line : `- ${line}`).join('\n');
  }

  if (command === 'number') {
    return lines.map((line, index) => /^\d+\. /.test(line) ? line : `${index + 1}. ${line}`).join('\n');
  }

  if (command === 'link') {
    return `[${value}](https://)`;
  }

  return value
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/^[-*]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

function metric(value, label) {
  return `<div class="metric"><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span></div>`;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function escapeAttribute(value) {
  return escapeHtml(value || '#');
}
