export function computeJedecFuseChecksum(fuses: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < fuses.length; i += 8) {
    let byteVal = 0;
    for (let b = 0; b < 8 && i + b < fuses.length; b++) {
      if (fuses[i + b] === 1) {
        byteVal |= 1 << b;
      }
    }
    sum = (sum + byteVal) & 0xffff;
  }
  return sum;
}

export function computeTransmissionChecksum(contentBetweenStxEtx: string): number {
  let sum = 0;
  for (let i = 0; i < contentBetweenStxEtx.length; i++) {
    sum = (sum + contentBetweenStxEtx.charCodeAt(i)) & 0xffff;
  }
  return sum;
}
