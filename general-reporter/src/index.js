import { getFeeds, parseLookback, scrapeNews } from './scraper.js';

async function main() {
  const lookback = parseLookback(readLookbackArg());
  const feeds = getFeeds(process.env.NEWS_FEEDS, { lookbackMs: lookback.ms });
  const result = await scrapeNews({ feeds, lookback: lookback.label });

  console.log(`UAE sports news from the last ${result.lookback.label}, since ${result.since}`);
  console.log(`Checking ${feeds.length} feed${feeds.length === 1 ? '' : 's'}...\n`);

  result.failedFeeds.forEach((failure) => {
    console.error(`Feed failed: ${failure.url}`);
    console.error(`  ${failure.error}\n`);
  });

  if (result.failedFeeds.length === feeds.length) {
    console.error('All feeds failed; no news could be checked.');
    process.exitCode = 1;
    return;
  }

  if (result.stories.length === 0) {
    console.log(`No UAE sports stories found in the last ${result.lookback.label}.`);
    return;
  }

  result.stories.forEach((story, index) => {
    console.log(`${index + 1}. ${story.title}`);
    console.log(`   Published: ${story.pubDate}`);
    if (story.source) {
      console.log(`   Source: ${story.source}`);
    }
    console.log(`   Link: ${story.link}`);
    if (story.description) {
      console.log(`   Summary: ${story.description}`);
    }
    console.log('');
  });

  console.log(`Logged ${result.stories.length} stor${result.stories.length === 1 ? 'y' : 'ies'}.`);
}

function readLookbackArg() {
  const args = process.argv.slice(2);
  const option = args.find((arg) => arg.startsWith('--lookback=') || arg.startsWith('--time='));

  if (option) {
    return option.slice(option.indexOf('=') + 1);
  }

  return args.join(' ')
    || process.env.npm_config_lookback
    || process.env.npm_config_time
    || process.env.NEWS_LOOKBACK;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
