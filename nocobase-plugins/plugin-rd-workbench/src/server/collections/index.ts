import rdProjects from './rd_projects';
import rdWorkflowNodes from './rd_workflow_nodes';
import rdRefreshRequests from './rd_refresh_requests';
import rdPlmParts from './rd_plm_parts';
import rdPlmBomHeaders from './rd_plm_bom_headers';
import rdPlmBomRows from './rd_plm_bom_rows';
import rdPlmEcns from './rd_plm_ecns';
import rdPlmCadFiles from './rd_plm_cad_files';
import rdPlmSapJobs from './rd_plm_sap_jobs';
import rdPlmBomBaselines from './rd_plm_bom_baselines';
import rdPlmPartRequests from './rd_plm_part_requests';
import rdPlmEcrs from './rd_plm_ecrs';
import rdPlmFiles from './rd_plm_files';
import rdPlmReleasePackages from './rd_plm_release_packages';
import rdPlmQualityIssues from './rd_plm_quality_issues';
import rdPlmComplianceCerts from './rd_plm_compliance_certs';
import rdPlmRequirements from './rd_plm_requirements';
import rdPlmFileMarkups from './rd_plm_file_markups';

export const RD_WORKBENCH_COLLECTIONS = [
  rdProjects,
  rdWorkflowNodes,
  rdRefreshRequests,
  rdPlmParts,
  rdPlmBomHeaders,
  rdPlmBomRows,
  rdPlmEcns,
  rdPlmCadFiles,
  rdPlmSapJobs,
  rdPlmBomBaselines,
  rdPlmPartRequests,
  rdPlmEcrs,
  rdPlmFiles,
  rdPlmReleasePackages,
  rdPlmQualityIssues,
  rdPlmComplianceCerts,
  rdPlmRequirements,
  rdPlmFileMarkups,
] as const;

export const RD_WORKBENCH_COLLECTION_NAMES = RD_WORKBENCH_COLLECTIONS.map((c) => c.name);
