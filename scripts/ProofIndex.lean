import Percolator

/-! Writes the promises of the Audit pages and the theorems that state them, as JSON.
Run from the percolator-lean root after the build: lake env lean ProofIndex.lean -/

open Lean Meta

def declarations (env : Environment) : Array (Name × Name) := Id.run do
  let mut found := #[]
  for (module, data) in env.header.moduleNames.zip env.header.moduleData do
    if module.getRoot == `Percolator then found := found ++ data.constNames.map (module, ·)
  return found

def offered : List Name := [`AtLeastThisManyAccounts, `ExactlyThisManyAccounts]

def isSentence (module : Name) (info : ConstantInfo) : Bool :=
  let defined := match info with
    | .defnInfo _ | .opaqueInfo _ | .inductInfo _ => true
    | _ => false
  let parts := module.components
  defined && parts.contains `Audit && info.type.consumeMData == .sort .zero &&
    !offered.any (·.isSuffixOf info.name)

partial def states (env : Environment) (statement : Expr) (found : NameSet) : NameSet := Id.run do
  match statement.consumeMData with
  | .app (.app (.const ``And _) a) b => return states env b (states env a found)
  | .const name _ =>
    if found.contains name then return found
    let some info := env.find? name | return found
    unless info.type.consumeMData == .sort .zero do return found
    let found := found.insert name
    let .defnInfo d := info | return found
    return states env d.value found
  | _ => return found

partial def conjuncts (e : Expr) : List Expr :=
  match e.consumeMData with
  | .app (.app (.const ``And _) a) b => conjuncts a ++ conjuncts b
  | e => [e]

def statesForAll (statement : Expr) : MetaM (List (Name × Bool)) :=
  forallTelescope statement fun parameters conclusion => do
    for x in parameters do
      if ← isProp (← inferType x) then return []
    return (conjuncts conclusion).filterMap fun e => e.getAppFn.constName?.map fun name =>
      let given := e.getAppArgs.toList
      (name, given.all (·.isFVar) && given.eraseDups.length == given.length)

def moduleFile (m : Name) : String := m.toString.replace "." "/" ++ ".lean"

def lineOf (env : Environment) (n : Name) : Nat :=
  match declRangeExt.find? (level := .exported) env n with
  | some r => r.range.pos.line
  | none => 0

def endLineOf (env : Environment) (n : Name) : Nat :=
  match declRangeExt.find? (level := .exported) env n with
  | some r => r.range.endPos.line
  | none => 0

#eval show MetaM Unit from do
  let env ← getEnv
  let all := declarations env
  let mut sentences : Array (Name × Name) := #[]
  let mut withParams : Array (Name × Name) := #[]
  let mut used : NameSet := {}
  for (module, name) in all do
    let some info := env.find? name | continue
    if isSentence module info then sentences := sentences.push (module, name)
    unless (module.components).contains `Audit do continue
    if info.isTheorem then continue
    let mut inside := info.type.getUsedConstants
    if let some value := info.value? then inside := inside ++ value.getUsedConstants
    if let .inductInfo i := info then
      for c in i.ctors do
        if let some c := env.find? c then inside := inside ++ c.type.getUsedConstants
    for u in inside do
      if u != name && !name.isPrefixOf u then used := used.insert u
    let defined := match info with
      | .defnInfo _ | .inductInfo _ => true
      | _ => false
    let isProposition := info.type.isForall && info.type.getForallBody.consumeMData == .sort .zero
    if defined && isProposition && !name.isInternal && !env.isProjectionFn name then
      withParams := withParams.push (module, name)
  withParams := withParams.filter (!used.contains ·.2)

  let sentenceNames : NameSet := sentences.foldl (fun s (_, n) => s.insert n) {}
  let paramNames : NameSet := withParams.foldl (fun s (_, n) => s.insert n) {}

  -- theorem -> sentences it states
  let mut proofs : Array Json := #[]
  let mut thmCount : Std.HashMap Name Nat := {}
  let mut thmModules : Array Name := #[]
  for (module, name) in all do
    let some info := env.find? name | continue
    if info.isTheorem && !name.isInternal then
      if !thmCount.contains module then thmModules := thmModules.push module
      thmCount := thmCount.insert module ((thmCount.getD module 0) + 1)
    let .thmInfo t := info | continue
    if name.isInternal then continue
    let mut direct : List Name := []
    let mut underPremises := false
    if t.type.isForall then
      underPremises := true
      direct := (states env t.type.getForallBody {}).toList
    else
      direct := (states env t.type {}).toList
    let directS := direct.filter sentenceNames.contains
    let mut paramS : List (Name × Bool) := []
    if withParams.any fun (_, s) => t.type.getUsedConstants.contains s then
      paramS := (← statesForAll t.type).filter (paramNames.contains ·.1)
    if directS.isEmpty && paramS.isEmpty then continue
    let doc := (← findDocString? env name).getD ""
    proofs := proofs.push <| Json.mkObj [
      ("name", name.toString), ("module", module.toString), ("file", moduleFile module),
      ("line", lineOf env name), ("endLine", endLineOf env name), ("doc", doc),
      ("states", Json.arr (directS.map (fun n => Json.str n.toString)).toArray),
      ("underPremises", underPremises),
      ("statesForAll", Json.arr (paramS.filter (·.2) |>.map (fun (n, _) => Json.str n.toString) |>.toArray)),
      ("statesForSome", Json.arr (paramS.filter (!·.2) |>.map (fun (n, _) => Json.str n.toString) |>.toArray))]

  let mut out : Array Json := #[]
  for (module, name) in sentences ++ withParams do
    let doc := (← findDocString? env name).getD ""
    let some info := env.find? name | continue
    let kind := match info with | .inductInfo _ => "structure" | _ => "def"
    out := out.push <| Json.mkObj [
      ("name", name.toString), ("module", module.toString), ("file", moduleFile module),
      ("line", lineOf env name), ("doc", doc), ("kind", kind),
      ("params", paramNames.contains name)]

  let mut mods : Array Json := #[]
  let mut seen : NameSet := {}
  for (module, _) in all do
    if seen.contains module then continue
    seen := seen.insert module
    mods := mods.push <| Json.mkObj [
      ("module", module.toString), ("file", moduleFile module),
      ("theorems", thmCount.getD module 0)]

  let j := Json.mkObj [("promises", Json.arr out), ("proofs", Json.arr proofs), ("modules", Json.arr mods)]
  IO.FS.writeFile "proof-index.json" j.pretty
  IO.println s!"{out.size} promises, {proofs.size} proving theorems"
