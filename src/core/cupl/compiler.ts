import { parseCupl } from './parser';
import { analyzeCuplSemantics } from './semantic';
import { optimizeLogicIR } from '../ir/optimizer';
import { fitLogicToDevice } from '../fitter/fitter';
import {
  buildCompiledModelFromFit,
  buildCompiledModelFromJedec,
  encodeFitResultToJedec,
} from '../jedec/jedec';
import type { CompilationOutput, DeviceId, Diagnostic } from '../types';

export function compileCuplProject(source: string, deviceId: DeviceId): CompilationOutput {
  const diagnostics: Diagnostic[] = [];

  // 1. Lexer + Parser
  const parsed = parseCupl(source);
  diagnostics.push(...parsed.diagnostics);
  if (!parsed.program || parsed.diagnostics.some((d) => d.severity === 'error')) {
    return {
      success: false,
      deviceId,
      diagnostics,
      timestamp: Date.now(),
    };
  }

  // 2. Semantic analysis + initial IR
  const semantic = analyzeCuplSemantics(parsed.program, deviceId);
  diagnostics.push(...semantic.diagnostics);
  if (!semantic.ir || semantic.diagnostics.some((d) => d.severity === 'error')) {
    return {
      success: false,
      deviceId,
      diagnostics,
      ast: parsed.program,
      timestamp: Date.now(),
    };
  }

  // 3. Boolean optimization (SOP minimization)
  const optimizedIr = optimizeLogicIR(semantic.ir);

  // 4. Device Fitting
  const fitResult = fitLogicToDevice(optimizedIr, deviceId);
  diagnostics.push(...fitResult.diagnostics);
  if (!fitResult.success) {
    return {
      success: false,
      deviceId,
      diagnostics,
      ast: parsed.program,
      ir: semantic.ir,
      optimizedIr,
      fitResult,
      timestamp: Date.now(),
    };
  }

  // 5. JEDEC Encoding & Reconstruction of executable CompiledGalModel
  const designName = parsed.program.header.name || 'GAL_DESIGN';
  const jedec = encodeFitResultToJedec(fitResult, designName);
  const pinNamesOverride: Record<number, string> = {};
  for (const p of fitResult.pinAssignments) {
    pinNamesOverride[p.pin] = p.signalName;
  }
  const compiledModel = fitResult.isCpld
    ? buildCompiledModelFromFit(fitResult)
    : buildCompiledModelFromJedec(jedec, pinNamesOverride);
  compiledModel.origin = 'compiled-cupl';

  return {
    success: true,
    deviceId,
    diagnostics,
    ast: parsed.program,
    ir: semantic.ir,
    optimizedIr,
    fitResult,
    jedec,
    compiledModel,
    timestamp: Date.now(),
  };
}
