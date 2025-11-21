function calculateIMC(weightKg, heightM) {
  if (!weightKg || !heightM) return null;
  const imc = weightKg / (heightM * heightM);
  return Math.round(imc * 10) / 10;
}

module.exports = { calculateIMC };
