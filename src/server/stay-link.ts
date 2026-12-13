import type { StayExtractionResult } from '../shared/types.js';
import type { AppConfig } from './config.js';
import { extractStayWithGemini } from './gemini.js';
import { fetchListing, quotedPrices } from './listing-image.js';

export async function extractListing(
  config: AppConfig,
  input: string,
  originCity: string,
): Promise<StayExtractionResult> {
  const link = input.match(/https?:\/\/[^\s<>"']+/i)?.[0].replace(/[),.]+$/, '');
  const metadata = link ? await fetchListing(link) : {};
  const notes = link ? input.replace(link, '').trim() : input;
  const prices = quotedPrices(notes);
  let suggestion: StayExtractionResult = {};
  if (config.geminiApiKey) {
    try {
      const context = [
        metadata.url || link,
        notes,
        metadata.name,
        metadata.location,
        metadata.datesText,
        metadata.notes,
      ]
        .filter(Boolean)
        .join('\n');
      suggestion = await extractStayWithGemini(config, context, originCity);
    } catch {
      // A failed AI request should not discard details from the shared page.
    }
  }
  const result = { ...suggestion, ...metadata, ...prices };
  if (link) {
    result.url = metadata.url || (link.length <= 2000 ? link : undefined);
    // A search result can be for other dates. Only use explicit, labeled quotes.
    result.priceTotalCents = prices.priceTotalCents ?? metadata.priceTotalCents;
    result.pricePerNightCents = prices.pricePerNightCents ?? metadata.pricePerNightCents;
    result.aiSummary = [
      metadata.location || metadata.imageUrl || metadata.datesText
        ? 'Found listing details. Review them before saving.'
        : 'Check the details. This site may restrict access to the listing.',
      !result.priceTotalCents && !result.pricePerNightCents
        ? 'No quoted price found. Paste a price with the link (e.g. $1,200 total) or enter it below.'
        : '',
    ]
      .join(' ')
      .trim();
  } else if (!Object.keys(result).length) throw new Error('No listing details');
  return result;
}
