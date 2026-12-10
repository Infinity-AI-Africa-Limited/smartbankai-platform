import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = process.cwd();
const manifestPath = resolve(
  repoRoot,
  "contracts/ml-orchestrator.compatibility.json"
);
const platformContractPath = resolve(
  repoRoot,
  "contracts/ml-orchestrator.v1.openapi.yaml"
);
const mlContractPath = process.env.ML_CONTRACT_PATH
  ? resolve(repoRoot, process.env.ML_CONTRACT_PATH)
  : resolve(
      repoRoot,
      "../smartbankAI-ml/contracts/ml-orchestrator.v1.openapi.yaml"
    );

if (mlContractPath === platformContractPath)
  throw new Error(
    "The ML compatibility gate must read the independent companion contract, not compare the platform contract with itself."
  );
for (const path of [manifestPath, platformContractPath, mlContractPath]) {
  if (!existsSync(path))
    throw new Error(`Required ML compatibility file is missing: ${path}`);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
if (!/^[a-f0-9]{40}$/.test(manifest.pinnedMlCommit))
  throw new Error("Pin the full immutable ML commit SHA.");
const revision = process.env.ML_CONTRACT_REVISION;
if (revision && revision !== manifest.pinnedMlCommit)
  throw new Error(
    "The companion contract source revision does not match the reviewed pin."
  );
const platformContract = readFileSync(platformContractPath);
const mlContract = readFileSync(mlContractPath);
for (const [name, contract] of [
  ["Platform", platformContract],
  ["ML", mlContract],
]) {
  if (
    !contract.toString("utf8").includes(`version: ${manifest.contractVersion}`)
  )
    throw new Error(
      `${name} OpenAPI contract does not declare pinned version ${manifest.contractVersion}`
    );
}
if (!platformContract.equals(mlContract))
  throw new Error(
    "Platform and ML OpenAPI contracts differ. Update both in reviewed, compatible pull requests."
  );
console.log(
  `ML contract bytes match version ${manifest.contractVersion}. ${revision ? `Source revision: ${revision}` : `Expected revision: ${manifest.pinnedMlCommit}; source revision was not attested by this invocation.`}`
);
