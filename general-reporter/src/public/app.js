const refreshButton = document.querySelector('#refresh');
const themeToggleButton = document.querySelector('#theme-toggle');
const clearFeedsButton = document.querySelector('#clear-feeds');
const statusNode = document.querySelector('#status');
const feedsNode = document.querySelector('#feeds');
const articleDirNode = document.querySelector('#article-dir');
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
const deleteArticlesButton = document.querySelector('#delete-articles');
const openEditorButton = document.querySelector('#open-editor');
const mergeTitleNode = document.querySelector('#merge-title');
const mergeStatusNode = document.querySelector('#merge-status');
const editorFileNode = document.querySelector('#editor-file');
const editorTitleNode = document.querySelector('#editor-title');
const editorSummaryNode = document.querySelector('#editor-summary');
const editorWordCountNode = document.querySelector('#editor-word-count');
const saveDraftButton = document.querySelector('#save-draft');
const refineDraftButton = document.querySelector('#refine-draft');
const refreshDraftButton = document.querySelector('#refresh-draft');
const saveEditorButton = document.querySelector('#save-editor');
const editorStatusNode = document.querySelector('#editor-status');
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
let activeDraftFileName = '';
let isSyncingTitle = false;

// Same Quill editor and toolbar as the scoreboard-admin article form
// (PrimeNG p-editor is Quill underneath; the toolbar markup mirrors its template).
const quill = new Quill('#quill-editor', {
  theme: 'snow',
  placeholder: 'Open an article to edit its text.',
  readOnly: true,
  modules: {
    toolbar: {
      container: '#editor-toolbar',
      handlers: {
        image: insertImageFromUrl
      }
    }
  }
});

themeToggleButton.addEventListener('click', toggleTheme);
refreshButton.addEventListener('click', loadNews);
refreshArticlesButton.addEventListener('click', loadArticles);
mergeArticlesButton.addEventListener('click', mergeSelectedArticles);
deleteArticlesButton.addEventListener('click', deleteSelectedArticles);
openEditorButton.addEventListener('click', openSelectedArticleInEditor);
saveDraftButton.addEventListener('click', saveDraftArticle);
refineDraftButton.addEventListener('click', refineDraft);
refreshDraftButton.addEventListener('click', refreshDraft);
saveEditorButton.addEventListener('click', saveEditedArticle);
publishArticleButton.addEventListener('click', publishArticle);
quill.on('text-change', (delta, oldDelta, source) => {
  if (source !== 'user') {
    return;
  }

  editorStatusNode.textContent = '';
  publishStatusNode.textContent = '';
  updateEditorWordCount();
});
editorTitleNode.addEventListener('input', () => {
  editorStatusNode.textContent = '';

  if (editorTitleNode.value.includes('\n')) {
    editorTitleNode.value = editorTitleNode.value.replace(/\n+/g, ' ');
  }

  syncEditableField(editorTitleNode, publishTitleNode);
  autosizeEditorTitle();
});
editorTitleNode.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    quill.focus();
  }
});
publishTitleNode.addEventListener('input', () => {
  publishStatusNode.textContent = '';
  syncEditableField(publishTitleNode, editorTitleNode);
  autosizeEditorTitle();
});
editorSummaryNode.addEventListener('input', () => {
  editorStatusNode.textContent = '';
  syncEditableField(editorSummaryNode, publishSummaryNode);
});
publishSummaryNode.addEventListener('input', () => {
  syncEditableField(publishSummaryNode, editorSummaryNode);
});
[publishAuthorNode, publishSportNode, publishCategoryNode, publishStatusSelectNode, publishSummaryNode].forEach((node) => {
  node.addEventListener('input', () => {
    publishStatusNode.textContent = '';
  });
});
clearFeedsButton.addEventListener('click', () => {
  feedsNode.value = '';
  loadNews();
});
lookbackUnitNode.addEventListener('change', () => {
  lookbackAmountNode.value = String(lookbackDefaults[lookbackUnitNode.value] || 24);
});
articleDirNode.value = localStorage.getItem('articleDir') || '';
articleDirNode.addEventListener('input', () => {
  localStorage.setItem('articleDir', articleDirNode.value);
  articlesLoaded = false;
});
// Re-check the new folder once editing settles, so tab availability stays honest.
articleDirNode.addEventListener('change', loadArticles);
storiesNode.addEventListener('click', handleStoryClick);
articleListNode.addEventListener('change', handleArticleSelection);
tabButtons.forEach((button) => {
  button.addEventListener('click', () => showTab(button.dataset.tab));
});

syncThemeToggle();
loadNews();
loadArticles();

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
  const targetTab = tabButtons.find((button) => button.dataset.tab === tabName);

  if (targetTab?.disabled) {
    return;
  }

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

  // scrollHeight is 0 while the panel is hidden, so resize once it is visible.
  if (tabName === 'edit') {
    autosizeEditorTitle();
  }
}

async function loadNews() {
  const feedQuery = feedsNode.value.trim();
  const params = new URLSearchParams();
  const lookback = readLookback();
  const articleDir = articleDirValue();

  params.set('lookback', lookback);

  if (feedQuery) {
    params.set('feeds', feedQuery);
  }

  if (articleDir) {
    params.set('articleDir', articleDir);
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
    payload.excludedCount ? metric(payload.excludedCount, 'already extracted') : '',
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

function articleDirValue() {
  return articleDirNode.value.trim();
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
        url: story.link,
        articleDir: articleDirValue()
      })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    status.textContent = `Saved to ${payload.fileName}`;
    articlesLoaded = false;
    setTabEnabled('analyze', true);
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

  const params = new URLSearchParams();
  const articleDir = articleDirValue();

  if (articleDir) {
    params.set('articleDir', articleDir);
  }

  try {
    const response = await fetch(`/api/articles?${params}`);
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    extractedArticles = payload.articles || [];
    articlesLoaded = true;
    selectedArticleFiles.clear();
    renderArticleLibrary();
    updateTabAvailability();
  } catch (error) {
    articleCountNode.textContent = 'Unable to load extracted articles.';
    articleListNode.innerHTML = `<div class="error">Unable to load extracted articles: ${escapeHtml(error.message)}</div>`;
    articlePreviewNode.replaceChildren();
    // Keep Analyze reachable so the error is visible and Refresh can retry.
    setTabEnabled('analyze', true);
  } finally {
    setArticlesLoading(false);
  }
}

function updateTabAvailability() {
  const hasOpenArticle = Boolean(activeEditorFileName);

  setTabEnabled('analyze', extractedArticles.length > 0);
  setTabEnabled('edit', hasOpenArticle);
  setTabEnabled('publish', hasOpenArticle);
}

function setTabEnabled(tabName, enabled) {
  const button = tabButtons.find((item) => item.dataset.tab === tabName);

  if (!button) {
    return;
  }

  button.disabled = !enabled;
  button.title = enabled
    ? ''
    : tabName === 'analyze'
      ? 'Extract stories from the Scrape tab first'
      : 'Open an article from the Analyze tab first';
}

function setArticlesLoading(isLoading) {
  refreshArticlesButton.disabled = isLoading;
  mergeArticlesButton.disabled = isLoading || selectedArticleFiles.size < 2;
  deleteArticlesButton.disabled = isLoading || !selectedArticleFiles.size;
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
  deleteArticlesButton.disabled = !selectedCount;
  deleteArticlesButton.textContent = selectedCount
    ? `Delete ${selectedCount} ${selectedCount === 1 ? 'Article' : 'Articles'}`
    : 'Delete Selected';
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
        title: mergeTitleNode.value,
        articleDir: articleDirValue()
      })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    mergeTitleNode.value = '';

    if (fileNames.includes(activeEditorFileName)) {
      resetEditor();
    }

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

async function deleteSelectedArticles() {
  const fileNames = [...selectedArticleFiles];

  if (!fileNames.length) {
    return;
  }

  const label = fileNames.length === 1 ? 'article' : 'articles';

  if (!window.confirm(`Delete ${fileNames.length} extracted ${label}? This cannot be undone.`)) {
    return;
  }

  deleteArticlesButton.disabled = true;
  mergeArticlesButton.disabled = true;
  refreshArticlesButton.disabled = true;
  mergeStatusNode.textContent = 'Deleting selected articles...';
  mergeStatusNode.className = 'extract-status';

  try {
    const response = await fetch('/api/articles', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ fileNames, articleDir: articleDirValue() })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    if (fileNames.includes(activeEditorFileName)) {
      resetEditor();
    }

    await loadArticles();
    mergeStatusNode.textContent = `Deleted ${payload.deletedCount} ${payload.deletedCount === 1 ? 'article' : 'articles'}.`;
  } catch (error) {
    mergeStatusNode.textContent = `Unable to delete: ${error.message}`;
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
  activeDraftFileName = '';
  editorTitleNode.value = article.title || '';
  publishTitleNode.value = article.title || '';
  editorSummaryNode.value = '';
  publishSportNode.value = '';
  publishCategoryNode.value = 'NEWS';
  publishStatusSelectNode.value = 'PUBLISHED';
  publishSummaryNode.value = '';
  setEditorContent(article.content || '');
  editorFileNode.textContent = article.fileName;
  publishFileNode.textContent = article.fileName;
  editorTitleNode.disabled = false;
  editorSummaryNode.disabled = false;
  publishTitleNode.disabled = false;
  publishAuthorNode.disabled = false;
  publishSportNode.disabled = false;
  publishCategoryNode.disabled = false;
  publishStatusSelectNode.disabled = false;
  publishSummaryNode.disabled = false;
  publishArticleButton.disabled = false;
  quill.enable(true);
  saveDraftButton.disabled = false;
  refineDraftButton.disabled = false;
  refreshDraftButton.disabled = true;
  saveEditorButton.disabled = false;
  editorStatusNode.textContent = '';
  publishStatusNode.textContent = '';
  updateTabAvailability();
  showTab('edit');
  autosizeEditorTitle();
  quill.focus();
}

// Called when the article that is open in the editor no longer exists
// (deleted or merged away): clears and locks Edit/Publish again.
function resetEditor() {
  activeEditorFileName = '';
  activeDraftFileName = '';
  editorTitleNode.value = '';
  editorSummaryNode.value = '';
  publishTitleNode.value = '';
  publishAuthorNode.value = '';
  publishSummaryNode.value = '';
  setEditorContent('');
  quill.enable(false);
  editorTitleNode.disabled = true;
  editorSummaryNode.disabled = true;
  publishTitleNode.disabled = true;
  publishAuthorNode.disabled = true;
  publishSportNode.disabled = true;
  publishCategoryNode.disabled = true;
  publishStatusSelectNode.disabled = true;
  publishSummaryNode.disabled = true;
  publishArticleButton.disabled = true;
  saveDraftButton.disabled = true;
  refineDraftButton.disabled = true;
  refreshDraftButton.disabled = true;
  saveEditorButton.disabled = true;
  editorFileNode.textContent = 'Choose one article in Analyze, then open it here.';
  publishFileNode.textContent = 'Open an article in Edit before preparing it for publishing.';
  editorStatusNode.textContent = '';
  publishStatusNode.textContent = '';
  autosizeEditorTitle();
  updateTabAvailability();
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
        content: editorContentValue(),
        articleDir: articleDirValue()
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
    const draft = await persistDraft();
    editorStatusNode.textContent = `Draft saved to edited/${draft.fileName}`;
  } catch (error) {
    editorStatusNode.textContent = `Unable to save draft: ${error.message}`;
  } finally {
    saveDraftButton.disabled = false;
  }
}

async function persistDraft() {
  const response = await fetch('/api/articles/draft', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      sourceFileName: activeEditorFileName,
      title: editorTitleNode.value,
      content: editorContentValue()
    })
  });
  const payload = await response.json();

  if (!response.ok && payload.error) {
    throw new Error(payload.error);
  }

  activeDraftFileName = payload.draft.fileName;
  refreshDraftButton.disabled = false;
  return payload.draft;
}

async function refineDraft() {
  if (!activeEditorFileName) {
    return;
  }

  refineDraftButton.disabled = true;
  refreshDraftButton.disabled = true;

  try {
    // Refine runs against the saved draft file, so save one first if needed.
    if (!activeDraftFileName) {
      editorStatusNode.textContent = 'Saving draft...';
      await persistDraft();
    }

    editorStatusNode.textContent = `Refining edited/${activeDraftFileName}...`;

    const response = await fetch('/api/articles/refine', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ fileName: activeDraftFileName })
    });
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    editorStatusNode.textContent = `Refined edited/${payload.fileName}. Click Refresh to load it.`;
  } catch (error) {
    editorStatusNode.textContent = `Unable to refine: ${error.message}`;
  } finally {
    refineDraftButton.disabled = false;
    refreshDraftButton.disabled = !activeDraftFileName;
  }
}

async function refreshDraft() {
  if (!activeDraftFileName) {
    return;
  }

  refreshDraftButton.disabled = true;
  editorStatusNode.textContent = `Reloading edited/${activeDraftFileName}...`;

  try {
    const response = await fetch(`/api/articles/draft?fileName=${encodeURIComponent(activeDraftFileName)}`);
    const payload = await response.json();

    if (!response.ok && payload.error) {
      throw new Error(payload.error);
    }

    if (payload.draft.title) {
      editorTitleNode.value = payload.draft.title;
      syncEditableField(editorTitleNode, publishTitleNode);
      autosizeEditorTitle();
    }

    setEditorContent(payload.draft.content || '');
    editorStatusNode.textContent = `Loaded edited/${payload.draft.fileName}`;
  } catch (error) {
    editorStatusNode.textContent = `Unable to refresh: ${error.message}`;
  } finally {
    refreshDraftButton.disabled = !activeDraftFileName;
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
        content: editorContentValue(),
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

function autosizeEditorTitle() {
  editorTitleNode.style.height = 'auto';
  editorTitleNode.style.height = `${editorTitleNode.scrollHeight}px`;
}

function syncEditableField(sourceNode, targetNode) {
  if (isSyncingTitle) {
    return;
  }

  isSyncingTitle = true;
  targetNode.value = sourceNode.value;
  isSyncingTitle = false;
}

function setEditorContent(content) {
  const value = String(content || '');
  const html = /<([a-z][a-z0-9-]*)(\s[^>]*)?>/i.test(value) ? value : plainTextToHtml(value);

  quill.setContents(quill.clipboard.convert({ html }), 'silent');
  quill.history.clear();
  updateEditorWordCount();
}

function plainTextToHtml(value) {
  return value
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');
}

function editorContentValue() {
  const hasEmbeds = Boolean(quill.root.querySelector('img, iframe, video'));

  if (!quill.getText().trim() && !hasEmbeds) {
    return '';
  }

  return quill.root.innerHTML;
}

function insertImageFromUrl() {
  const url = String(window.prompt('Image URL') || '').trim();

  if (!/^https?:\/\//i.test(url)) {
    return;
  }

  const range = quill.getSelection(true);
  quill.insertEmbed(range.index, 'image', url, 'user');
  quill.setSelection(range.index + 1, 0, 'silent');
}

function updateEditorWordCount() {
  const text = quill.getText().replace(/\s+/g, ' ').trim();
  const count = text ? text.split(' ').length : 0;

  editorWordCountNode.textContent = count ? `${count} ${count === 1 ? 'word' : 'words'}` : '';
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
