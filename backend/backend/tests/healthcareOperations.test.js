const { canonicalText, diffSegments, diffFacts, categories } = require('../src/services/healthcareOperationsService');

describe('policy change detection', () => {
  test('whitespace-only changes do not produce a text change', () => {
    expect(canonicalText('One  line\n two')).toBe('One line two');
    expect(diffSegments([{ originalText: 'One  line\n two' }], [{ originalText: 'One line two' }])).toEqual({ added: [], removed: [] });
  });
  test('added and removed passages retain location', () => {
    const diff = diffSegments([{ originalText: 'Old rule', pageNumber: 2, sourceUrl: 'old' }], [{ originalText: 'New rule', pageNumber: 3, sourceUrl: 'new' }]);
    expect(diff.added[0]).toMatchObject({ text: 'New rule', pageNumber: 3, sourceUrl: 'new' });
    expect(diff.removed[0]).toMatchObject({ text: 'Old rule', pageNumber: 2, sourceUrl: 'old' });
    expect(categories(diff, [])).toEqual(['ADDED_CONTENT','REMOVED_CONTENT']);
  });
  test('structured authorization and coding differences are classified separately', () => {
    const changes = diffFacts([{ fieldName: 'prior_authorization', value: true }, { fieldName: 'procedure_codes', value: '95810' }], [{ fieldName: 'prior_authorization', value: false }, { fieldName: 'procedure_codes', value: '95811' }]);
    expect(changes).toHaveLength(2);
    expect(categories({ added: [], removed: [] }, changes)).toEqual(['AUTHORIZATION_CHANGED','CODING_CHANGED']);
  });
});
