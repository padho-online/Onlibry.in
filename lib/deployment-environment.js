export function deploymentEnvironment(env = process.env) {
  return env.ONLIBRY_DEPLOYMENT_ENV || env.VERCEL_ENV || 'preview';
}

export function isProductionDeployment() {
  return deploymentEnvironment() === 'production';
}
