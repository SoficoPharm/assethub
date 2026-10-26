import { canUpgradeToWindows11, osFamily, osLabel, readScanOsInfo, serialInUseMessage } from './devices.service';
import { branchCodeError, branchFilterId, matchesBranchFilter, selectableBranches, Branch } from './branches.service';
import { bulkDeleteSummary } from '../shared/delete-devices-dialog/delete-devices-dialog';

describe('OS helpers (Phase 6)', () => {
  it('classifies Windows 10, Windows 11 and everything else', () => {
    expect(osFamily('Microsoft Windows 11 Pro')).toBe('Windows 11');
    expect(osFamily('Microsoft Windows 10 Enterprise')).toBe('Windows 10');
    expect(osFamily('Ubuntu 24.04')).toBe('Unknown');
    expect(osFamily(null)).toBe('Unknown');
  });

  it('labels Windows by release, from the build or the version', () => {
    expect(osLabel({ osName: 'Microsoft Windows 11 Pro', osBuild: '22631.4317' })).toBe('Windows 11 23H2');
    expect(osLabel({ osName: 'Microsoft Windows 10 Pro', osVersion: '10.0.19045' })).toBe('Windows 10 22H2');
    expect(osLabel({ osName: 'Microsoft Windows 11 Pro', osBuild: '27000.1' })).toBe('Windows 11 build 27000');
    expect(osLabel({ osName: 'Microsoft Windows 11 Pro' })).toBe('Windows 11');
    expect(osLabel({ osName: 'Microsoft Windows Server 2022 Standard' })).toBe('Windows Server 2022 Standard');
    expect(osLabel({})).toBe('');
  });

  it('marks only Windows 10 machines the scan found ready', () => {
    expect(canUpgradeToWindows11({ osName: 'Microsoft Windows 10 Pro', win11Ready: true })).toBe(true);
    expect(canUpgradeToWindows11({ osName: 'Microsoft Windows 10 Pro', win11Ready: false })).toBe(false);
    expect(canUpgradeToWindows11({ osName: 'Microsoft Windows 10 Pro', win11Ready: null })).toBe(false);
    expect(canUpgradeToWindows11({ osName: 'Microsoft Windows 11 Pro', win11Ready: true })).toBe(false);
  });

  it('reads the new scan fields, with "Unknown" as empty', () => {
    const os = readScanOsInfo({
      osName: 'Microsoft Windows 10 Pro', osVersion: '10.0.19045', osBuild: '19045.5011',
      tpmVersion: 'Unknown', secureBoot: 'Unknown', win11Ready: true, scanDate: '2026-10-26T12:30:00+03:00'
    });

    expect(os).toEqual({
      osName: 'Microsoft Windows 10 Pro', osVersion: '10.0.19045', osBuild: '19045.5011',
      tpmVersion: '', secureBoot: null, win11Ready: true, lastScanAt: '2026-10-26T09:30:00.000Z'
    });
  });

  it('reads a file from the old script (osName and osVersion only)', () => {
    const os = readScanOsInfo({ osName: 'Microsoft Windows 10 Pro', osVersion: '10.0.19045' });

    expect(os).toEqual({
      osName: 'Microsoft Windows 10 Pro', osVersion: '10.0.19045', osBuild: '',
      tpmVersion: '', secureBoot: null, win11Ready: null, lastScanAt: ''
    });
  });

  it('accepts "True"/"False" text for the flags and ignores a bad scan date', () => {
    const os = readScanOsInfo({ secureBoot: 'False', win11Ready: 'True', scanDate: 'yesterday' });

    expect(os.secureBoot).toBe(false);
    expect(os.win11Ready).toBe(true);
    expect(os.lastScanAt).toBe('');
  });
});

describe('Delete helpers (Phase 6)', () => {
  it('summarizes a mixed bulk delete like "5 deleted, 2 skipped: DEV-0012 is assigned to Ahmed"', () => {
    const summary = bulkDeleteSummary({
      deleted: 5,
      skipped: 2,
      results: [
        { code: 'DEV-0012', name: 'Laptop', outcome: 'skipped', reason: 'DEV-0012 is assigned to Ahmed. Return it from Ahmed first.' },
        { code: 'DEV-0001', name: 'Bag', outcome: 'deleted', reason: null },
        { code: 'DEV-0099', name: null, outcome: 'skipped', reason: 'Device not found' }
      ]
    });

    expect(summary).toBe('5 deleted, 2 skipped: DEV-0012 is assigned to Ahmed; DEV-0099: device not found');
  });

  it('has no reasons when nothing was skipped', () => {
    expect(bulkDeleteSummary({ deleted: 3, skipped: 0, results: [] })).toBe('3 deleted, 0 skipped');
  });

  it('says when a serial belongs to a deleted device that can be restored', () => {
    expect(serialInUseMessage({ exists: true, deviceCode: 'DEV-0007', deviceName: 'Old laptop', isDeleted: true }))
      .toBe('Already used by DEV-0007 - Old laptop, a deleted device. A SuperAdmin can restore it from Devices → Show deleted.');
    expect(serialInUseMessage({ exists: true, deviceCode: 'DEV-0007', deviceName: 'Old laptop' }))
      .toBe('Already used by DEV-0007 - Old laptop');
  });
});

describe('Branch helpers (Phase 6)', () => {
  const branch = (id: number, isActive: boolean) => ({ id, name: `B${id}`, code: `B${id}`, isActive }) as Branch;

  it('checks the code like the API', () => {
    expect(branchCodeError('giza')).toBe('');
    expect(branchCodeError('')).toBe('');
    expect(branchCodeError('HQ-1')).toBe('Letters and digits only, e.g. HQ or GIZA.');
    expect(branchCodeError('ABCDEFGHIJK')).toBe('At most 10 characters.');
  });

  it('offers active branches plus the record\'s own inactive one', () => {
    const branches = [branch(1, true), branch(2, false), branch(3, false)];

    expect(selectableBranches(branches, 2).map(b => b.id)).toEqual([1, 2]);
    expect(selectableBranches(branches, null).map(b => b.id)).toEqual([1]);
  });

  it('turns a filter value into the API branchId and matches records', () => {
    expect(branchFilterId('all')).toBeNull();
    expect(branchFilterId('none')).toBe(0);
    expect(branchFilterId('7')).toBe(7);

    expect(matchesBranchFilter('all', 3)).toBe(true);
    expect(matchesBranchFilter('none', null)).toBe(true);
    expect(matchesBranchFilter('none', 3)).toBe(false);
    expect(matchesBranchFilter('3', 3)).toBe(true);
    expect(matchesBranchFilter('3', 4)).toBe(false);
  });
});
