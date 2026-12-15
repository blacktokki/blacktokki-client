const { execSync } = require('child_process');

console.log('🤖 AI 에이전트 스킬 설치를 시작합니다...');

const skills = ['junh0328/harness-diagnostics', 'skillrecordings/adr-skill'];

// Yarn Classic exports config keys that npm does not support.
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^npm_config_(argv$|version_|_.*_registry$)/i.test(key)) {
    delete env[key];
  }
}

for (const skill of skills) {
  try {
    execSync(`npx --yes skills add ${skill} -y`, { stdio: 'inherit', env });
  } catch (error) {
    console.error(`❌ 스킬 설치 실패 (${skill}):`, error.message);
    process.exit(1);
  }
}

console.log('✅ 모든 스킬 설치가 완료되었습니다!');
