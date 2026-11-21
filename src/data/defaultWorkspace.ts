import { CoverageScanResult, FakeGpsConfig, WorkspaceState } from '../types/flowguard';

export const DEFAULT_WORKSPACE: WorkspaceState = {
  version: 1,
  activeProjectId: 'proj_default',
  settings: {
    theme: 'light',
    screenshotConsentGranted: false,
    maskSensitivePatterns: 'password|passwd|secret|token|auth|bearer|api_key|ssn|pin|cvv',
  },
  projects: [
    {
      id: 'proj_default',
      name: 'My QA Workspace',
      domain: 'app.example.com',
      activeEnvironment: 'staging',
      flows: [],
      rbacRules: [],
      customRoles: [],
      customTestRules: [],
      contentAssertions: [],
      formulaChecks: [],
      visualChecks: [],
      stateTransitions: [],
      dateTimeRules: [],
      dataDependencies: [],
      businessDocs: [],
      businessNotes: [],
      discussionPoints: [],
      businessPolicies: [],
      bugReports: [],
      testCases: [],
      notices: [],
      approvalChain: [],
      approvalSketches: [],
      savedGpsLocations: [],
    },
  ],
};

export const DEFAULT_SCAN_RESULT: CoverageScanResult = {
  ok: true,
  pageUrl: '',
  pageTitle: 'No page scanned yet',
  scannedAt: undefined,
  elements: [],
};

export const DEFAULT_FAKE_GPS_CONFIG: FakeGpsConfig = {
  enabled: false,
  latitude: 23.8103,
  longitude: 90.4125,
  accuracy: 15,
  altitude: 12,
  heading: 0,
  speed: 0,
  locationLabel: 'Dhaka, Bangladesh',
  simulateMovement: false,
  routeEndLat: 23.8759,
  routeEndLng: 90.3795,
  routeIntervalSec: 3,
  showFloatingBadge: true,
  updatedAt: new Date(0).toISOString(),
};
