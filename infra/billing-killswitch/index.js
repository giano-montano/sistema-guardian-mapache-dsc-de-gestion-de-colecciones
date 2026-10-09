// Corte automático de facturación (E5a). Patrón oficial, adaptado sin Compute Engine:
// https://docs.cloud.google.com/billing/docs/how-to/disable-billing-with-notifications (consultado 2026-10-08)
// Presupuesto → Pub/Sub → esta función → desvincula la cuenta de facturación del proyecto.
// CONSECUENCIA: se detiene TODO el proyecto (Cloud Run, Tasks, AR), incluida esta función, y algunos
// recursos pueden borrarse. Se reactiva a mano. Las notificaciones llegan con retraso: no es un tope exacto.
const { CloudBillingClient } = require("@google-cloud/billing");

const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT;
const PROJECT_NAME = `projects/${PROJECT_ID}`;
const billing = new CloudBillingClient();

exports.stopBilling = async (pubsubEvent) => {
  const data = JSON.parse(Buffer.from(pubsubEvent.data, "base64").toString());
  if (data.costAmount <= data.budgetAmount) return `Sin acción (costo ${data.costAmount} ≤ presupuesto ${data.budgetAmount})`;
  if (!PROJECT_ID) return "Sin proyecto";
  const [info] = await billing.getProjectBillingInfo({ name: PROJECT_NAME }).catch(() => [{ billingEnabled: true }]);
  if (!info.billingEnabled) return "La facturación ya estaba desactivada";
  const [res] = await billing.updateProjectBillingInfo({ name: PROJECT_NAME, resource: { billingAccountName: "" } });
  return `Facturación desactivada: ${JSON.stringify(res)}`;
};
