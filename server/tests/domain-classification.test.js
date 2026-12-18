import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCollectionDomain } from '../domainClassification.js';

test('classifies business domains by schema evidence and supports product overrides', () => {
  const acquisition = classifyCollectionDomain({
    name: 'member_signups',
    fields: [
      { path: 'userId', type: 'string', sensitive: false },
      { path: 'source', type: 'string', sensitive: false },
      { path: 'createdAt', type: 'date', sensitive: false },
      { path: 'referrer', type: 'string', sensitive: false },
    ],
    productConfig: { collectionDomains: { member_signups: 'customer-acquisition-and-growth' } },
  });

  assert.equal(acquisition.domainId, 'customer-acquisition-and-growth');
  assert.equal(acquisition.manualReview, false);

  const monetization = classifyCollectionDomain({
    name: 'billing_history',
    fields: [
      { path: 'subscriptionId', type: 'string', sensitive: false },
      { path: 'amount', type: 'number', sensitive: false },
      { path: 'currency', type: 'string', sensitive: false },
      { path: 'paymentStatus', type: 'string', sensitive: false },
    ],
    productConfig: {},
  });

  assert.equal(monetization.domainId, 'subscriptions-payments-and-monetization');
  assert.equal(monetization.manualReview, false);

  const review = classifyCollectionDomain({
    name: 'mixed_records',
    fields: [
      { path: 'name', type: 'string', sensitive: false },
      { path: 'updatedAt', type: 'date', sensitive: false },
    ],
    productConfig: { manualReviewCollections: ['mixed_records'] },
  });

  assert.equal(review.domainId, 'manual-review');
  assert.equal(review.manualReview, true);
});
