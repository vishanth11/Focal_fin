const { publicUrl, processDocument, normalize, metadataFromSegments } = require('../src/services/healthcarePolicyService');

describe('healthcare policy processing', () => {
  test('requires HTTP(S) URLs without embedded credentials', () => {
    expect(() => publicUrl('file:///etc/passwd')).toThrow();
    expect(() => publicUrl('https://user:secret@example.com/policy')).toThrow();
    expect(publicUrl('https://example.com/policy').hostname).toBe('example.com');
  });
  test('HTML preserves headings and exact text evidence', async () => {
    const html = Buffer.from('<html><head><title>Medical Policy</title></head><body><nav>noise</nav><main><h2>Authorization</h2><p>Prior authorization is required.</p></main></body></html>');
    const result = await processDocument(html, 'HTML', 'https://example.com/policy');
    expect(result.title).toBe('Medical Policy');
    expect(result.segments).toEqual([expect.objectContaining({ sectionHeading: 'Authorization', originalText: 'Prior authorization is required.', sourceUrl: 'https://example.com/policy' })]);
  });
  test('empty HTML is flagged for review', async () => {
    expect((await processDocument(Buffer.from('<html><body></body></html>'), 'HTML', 'https://example.com')).needsReview).toBe(true);
  });
  test('normalization retains paragraph boundaries', () => {
    expect(normalize('First  line\n\n  Second line')).toBe('First line\n\nSecond line');
  });
  test('effective and publication dates are distinct and not inferred from retrieval', () => {
    const data = metadataFromSegments([{ originalText: 'Policy Number: 1234 Effective Date: 05/01/2025 Publication Date: April 2, 2025' }]);
    expect(data.reference).toBe('1234');
    expect(data.effectiveDate.toISOString().slice(0, 10)).toBe('2025-05-01');
    expect(data.publicationDate.toISOString().slice(0, 10)).toBe('2025-04-02');
    expect(metadataFromSegments([{ originalText: 'Downloaded today' }]).effectiveDate).toBeNull();
  });
});
