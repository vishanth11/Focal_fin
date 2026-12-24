const { classifyService, compareRows, applicableMedicare, metric } = require('../src/services/healthcareIntelligenceService');

describe('healthcare intelligence safeguards', () => {
  const service = { _id: 'service', name: 'Sleep studies', codes: ['95810'], synonyms: ['polysomnography'], status: 'APPROVED' };
  test('requires a unique approved mapping', () => {
    expect(classifyService({ codes: ['95810'], title: 'Sleep studies' }, [service]).status).toBe('EXACT_CODE');
    expect(classifyService({ codes: ['95810'], title: 'Unrelated surgery' }, [service]).status).toBe('NEEDS_REVIEW');
    expect(classifyService({ title: 'Polysomnography coverage' }, [service]).status).toBe('SYNONYM');
    expect(classifyService({ codes: ['12345'] }, [service]).status).toBe('NEEDS_REVIEW');
    expect(classifyService({ codes: ['95810'], title: 'Sleep studies' }, [service, { ...service, _id: 'other' }]).status).toBe('NEEDS_REVIEW');
  });
  test('requires evidence on both sides of an authorization variation', () => {
    const a = { version: 'a', authorization: 'REQUIRED', mappingStatus: 'EXACT_CODE', evidence: ['ea'] };
    const b = { version: 'b', authorization: 'NOT_REQUIRED', mappingStatus: 'EXACT_CODE', evidence: ['eb'] };
    expect(compareRows([a, b]).differences).toHaveLength(1);
    expect(compareRows([a, { ...b, evidence: [] }]).differences).toHaveLength(0);
    expect(compareRows([a, { ...b, authorization: 'UNKNOWN' }]).differences).toHaveLength(0);
  });
  test('LCD does not apply without matching jurisdiction or period', () => {
    const records = [{ kind: 'NCD', status: 'ACTIVE' }, { kind: 'LCD', jurisdiction: 'CA', status: 'ACTIVE', effectiveDate: new Date('2024-01-01') }];
    expect(applicableMedicare(records, {})).toHaveLength(1);
    expect(applicableMedicare(records, { jurisdiction: 'NY' })).toHaveLength(1);
    expect(applicableMedicare(records, { jurisdiction: 'CA', at: new Date('2023-01-01') })).toHaveLength(1);
    expect(applicableMedicare(records, { jurisdiction: 'CA', at: new Date('2025-01-01') })).toHaveLength(2);
  });
  test('metrics are computed from supplied labels, with undefined denominators explicit', () => {
    const gold = [{ fieldName: 'authorization', value: true }, { fieldName: 'coverage', value: 'COVERED' }];
    const predictions = [{ fieldName: 'authorization', value: true }, { fieldName: 'coverage', value: 'UNKNOWN' }];
    expect(metric(gold, predictions)).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5, f1: 0.5 });
    expect(metric([], []).f1).toBeNull();
  });
});
