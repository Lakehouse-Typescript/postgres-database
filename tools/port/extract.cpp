// Dumps the typed syntax tree of one Postgres C file as compact JSON.
// Input for emit.ts, which turns it into TypeScript.
#include "clang/AST/ASTConsumer.h"
#include "clang/AST/ASTContext.h"
#include "clang/AST/RecordLayout.h"
#include "clang/Frontend/CompilerInstance.h"
#include "clang/Frontend/FrontendActions.h"
#include "clang/Lex/Lexer.h"
#include "clang/Lex/Preprocessor.h"
#include "clang/Tooling/Tooling.h"
#include "clang/Tooling/CompilationDatabase.h"
#include "llvm/Support/raw_ostream.h"
#include <deque>
#include <map>
#include <set>
#include <string>

using namespace clang;
using std::string;

static string OutPath;

static string esc(llvm::StringRef s) {
  string r = "\"";
  for (unsigned char c : s) {
    if (c == '"' || c == '\\') { r += '\\'; r += (char)c; }
    else if (c < 32 || c >= 127) { char b[8]; snprintf(b, 8, "\\u%04x", c); r += b; }
    else r += (char)c;
  }
  return r + "\"";
}

struct Comment { unsigned line, end, col; string text; };
static std::vector<Comment> Comments;

class CommentSink : public CommentHandler {
public:
  bool HandleComment(Preprocessor &PP, SourceRange R) override {
    SourceManager &SM = PP.getSourceManager();
    if (!SM.isInMainFile(R.getBegin())) return false;
    llvm::StringRef t = Lexer::getSourceText(CharSourceRange::getCharRange(R), SM, PP.getLangOpts());
    Comments.push_back({SM.getSpellingLineNumber(R.getBegin()), SM.getSpellingLineNumber(R.getEnd()),
                        SM.getSpellingColumnNumber(R.getBegin()), t.str()});
    return false;
  }
};

class Dumper {
  ASTContext &C; Preprocessor &PP; SourceManager &SM; llvm::raw_ostream &OS;
  std::map<const void *, int> typeIds; std::vector<string> types;
  std::map<const Decl *, string> recNames; std::set<const Decl *> seen; std::set<string> usedNames;
  std::deque<const Decl *> work;
public:
  Dumper(ASTContext &c, Preprocessor &pp, llvm::raw_ostream &os) : C(c), PP(pp), SM(c.getSourceManager()), OS(os) {}

  string fileOf(SourceLocation L) {
    L = SM.getExpansionLoc(L);
    llvm::StringRef f = SM.getFilename(L);
    return f.str();
  }
  unsigned lineOf(SourceLocation L) { return SM.getExpansionLineNumber(L); }

  void need(const Decl *D) { if (D && seen.insert(D->getCanonicalDecl()).second) work.push_back(D); }

  string recName(const TagDecl *D) {
    const TagDecl *K = cast<TagDecl>(D->getCanonicalDecl());
    auto it = recNames.find(K); if (it != recNames.end()) return it->second;
    string n;
    if (D->getIdentifier()) n = D->getName().str();
    else if (auto *T = D->getTypedefNameForAnonDecl()) n = T->getName().str();
    else {
      // name after the field that holds it
      string parent = "Anon", fld;
      if (auto *P = dyn_cast<TagDecl>(D->getDeclContext())) {
        parent = recName(P);
        if (auto *PR = dyn_cast<RecordDecl>(P))
          for (auto *F : PR->fields()) {
            QualType T = F->getType();
            while (auto *A = C.getAsArrayType(T)) T = A->getElementType();
            if (auto *TT = T->getAs<TagType>()) if (TT->getDecl()->getCanonicalDecl() == K) { fld = F->getName().str(); if (fld.empty()) fld = "u" + std::to_string(F->getFieldIndex()); }
          }
      } else {
        fld = std::to_string(lineOf(D->getLocation()));
        string f = fileOf(D->getLocation()); auto p = f.rfind('/'); f = f.substr(p + 1); 
        for (auto &c : f) if (!isalnum(c)) c = '_';
        parent = "Anon_" + f;
      }
      n = parent + "_" + fld;
    }
    recNames[K] = n; return n;
  }

  int ty(QualType Q) {
    const void *key = Q.getAsOpaquePtr();
    auto it = typeIds.find(key); if (it != typeIds.end()) return it->second;
    string s; const Type *T = Q.getTypePtr();
    if (auto *TD = dyn_cast<TypedefType>(T)) {
      need(TD->getDecl()); int u = ty(TD->getDecl()->getUnderlyingType());
      s = "{\"k\":\"td\",\"n\":" + esc(TD->getDecl()->getName()) + ",\"t\":" + std::to_string(u) + "}";
    } else if (auto *E = dyn_cast<ElaboratedType>(T)) { int r = ty(E->getNamedType()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<ParenType>(T)) { int r = ty(P->getInnerType()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<AttributedType>(T)) { int r = ty(P->getModifiedType()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<MacroQualifiedType>(T)) { int r = ty(P->getUnderlyingType()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<TypeOfExprType>(T)) { int r = ty(P->getUnderlyingExpr()->getType()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<TypeOfType>(T)) { int r = ty(P->desugar()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<DecayedType>(T)) { int r = ty(P->getDecayedType()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<AdjustedType>(T)) { int r = ty(P->getAdjustedType()); typeIds[key] = r; return r; }
    else if (auto *P = dyn_cast<PointerType>(T)) {
      s = "{\"k\":\"ptr\",\"t\":" + std::to_string(ty(P->getPointeeType())) + "}";
    } else if (auto *A = dyn_cast<ConstantArrayType>(T)) {
      s = "{\"k\":\"arr\",\"t\":" + std::to_string(ty(A->getElementType())) + ",\"n\":" + std::to_string(A->getSize().getZExtValue()) + "}";
    } else if (auto *A = dyn_cast<ArrayType>(T)) {
      s = "{\"k\":\"arr\",\"t\":" + std::to_string(ty(A->getElementType())) + ",\"n\":-1}";
    } else if (auto *R = dyn_cast<RecordType>(T)) {
      need(R->getDecl());
      s = "{\"k\":\"rec\",\"n\":" + esc(recName(R->getDecl())) + "}";
    } else if (auto *E = dyn_cast<EnumType>(T)) {
      need(E->getDecl());
      s = "{\"k\":\"enum\",\"n\":" + esc(recName(E->getDecl())) + "}";
    } else if (auto *F = dyn_cast<FunctionProtoType>(T)) {
      string ps; for (auto p : F->param_types()) { if (!ps.empty()) ps += ","; ps += std::to_string(ty(p)); }
      s = "{\"k\":\"fn\",\"r\":" + std::to_string(ty(F->getReturnType())) + ",\"p\":[" + ps + "],\"v\":" + (F->isVariadic() ? "1" : "0") + "}";
    } else if (auto *F = dyn_cast<FunctionNoProtoType>(T)) {
      s = "{\"k\":\"fn\",\"r\":" + std::to_string(ty(F->getReturnType())) + ",\"p\":[],\"v\":1}";
    } else if (auto *B = dyn_cast<BuiltinType>(T)) {
      s = "{\"k\":\"b\",\"n\":" + esc(B->getName(C.getPrintingPolicy())) + "}";
    } else if (Q.getCanonicalType().getTypePtr() != T) { int r = ty(Q.getCanonicalType()); typeIds[key] = r; return r; }
    else s = "{\"k\":\"b\",\"n\":" + esc(Q.getAsString()) + "}";
    int id = types.size(); types.push_back(s); typeIds[key] = id; return id;
  }
  string T(QualType Q) { return ",\"t\":" + std::to_string(ty(Q)); }

  // Name of the object-like macro that this whole expression came from.
  string macroName(const Expr *E, string *where = nullptr) {
    SourceLocation b = E->getBeginLoc(), e = E->getEndLoc();
    if (!b.isMacroID() || !e.isMacroID()) return "";
    SourceLocation mb, me;
    if (!Lexer::isAtStartOfMacroExpansion(b, SM, C.getLangOpts(), &mb)) return "";
    if (!Lexer::isAtEndOfMacroExpansion(e, SM, C.getLangOpts(), &me)) return "";
    if (mb.isMacroID()) mb = SM.getExpansionLoc(mb);
    if (me.isMacroID()) me = SM.getExpansionLoc(me);
    if (mb != me) return "";
    llvm::SmallString<64> buf; Token tok;
    if (Lexer::getRawToken(mb, tok, SM, C.getLangOpts(), true)) return "";
    if (!tok.is(tok::raw_identifier)) return "";
    string name = tok.getRawIdentifier().str();
    IdentifierInfo *II = PP.getIdentifierInfo(name);
    const MacroInfo *MI = PP.getMacroInfo(II);
    if (!MI) { if (auto *MD = PP.getLocalMacroDirectiveHistory(II)) MI = MD->getMacroInfo(); }
    if (!MI || MI->isFunctionLike()) return "";
    if (where) *where = fileOf(MI->getDefinitionLoc());
    return name;
  }

  llvm::DenseMap<const Decl *, int> ids;
  int idOf(const Decl *D) { D = D->getCanonicalDecl(); auto it = ids.find(D); if (it != ids.end()) return it->second; int n = ids.size() + 1; ids[D] = n; return n; }

  void list(llvm::ArrayRef<const Expr *> v) { OS << "["; bool f = true; for (auto *e : v) { if (!f) OS << ","; f = false; expr(e); } OS << "]"; }

  bool constMacro(const Expr *E) {
    string mf, m = macroName(E, &mf); if (m.empty()) return false;
    QualType q = E->getType();
    if (!q->isArithmeticType() || E->isLValue()) return false;
    Expr::EvalResult R;
    if (!E->EvaluateAsRValue(R, C) || R.HasSideEffects) return false;
    string v;
    if (R.Val.isInt()) { llvm::SmallString<32> b; R.Val.getInt().toString(b, 10); v = b.str().str(); }
    else if (R.Val.isFloat()) { llvm::SmallString<32> b; bool li; llvm::APFloat F = R.Val.getFloat(); F.convert(llvm::APFloat::IEEEdouble(), llvm::APFloat::rmNearestTiesToEven, &li); char tmp[64]; snprintf(tmp, 64, "%.17g", F.convertToDouble()); v = tmp; }
    else return false;
    OS << "{\"k\":\"mc\",\"n\":" << esc(m) << ",\"v\":\"" << v << "\",\"mf\":" << esc(mf) << T(q) << "}";
    return true;
  }

  void expr(const Expr *E) {
    if (!E) { OS << "null"; return; }
    if (constMacro(E)) return;
    if (auto *P = dyn_cast<ParenExpr>(E)) return expr(P->getSubExpr());
    if (auto *P = dyn_cast<ConstantExpr>(E)) return expr(P->getSubExpr());
    if (auto *P = dyn_cast<ChooseExpr>(E)) return expr(P->getChosenSubExpr());
    if (auto *P = dyn_cast<GenericSelectionExpr>(E)) return expr(P->getResultExpr());
    if (auto *P = dyn_cast<OpaqueValueExpr>(E)) return expr(P->getSourceExpr());
    if (auto *L = dyn_cast<IntegerLiteral>(E)) {
      llvm::SmallString<32> b; L->getValue().toString(b, 10, L->getType()->isSignedIntegerType());
      // keep hexadecimal spelling when it was written that way
      string sp; if (L->getLocation().isValid()) sp = Lexer::getSpelling(CharSourceRange::getTokenRange(SM.getSpellingLoc(L->getLocation())).getBegin(), *new llvm::SmallString<16>, SM, C.getLangOpts()).str();
      OS << "{\"k\":\"i\",\"v\":\"" << b << "\""; if (sp.size() > 2 && sp[0] == '0' && (sp[1] == 'x' || sp[1] == 'X')) OS << ",\"x\":1"; OS << T(E->getType()) << "}"; return;
    }
    if (auto *L = dyn_cast<CharacterLiteral>(E)) { OS << "{\"k\":\"c\",\"v\":" << (int)L->getValue() << T(E->getType()) << "}"; return; }
    if (auto *L = dyn_cast<FloatingLiteral>(E)) { char tmp[64]; bool li; llvm::APFloat F = L->getValue(); F.convert(llvm::APFloat::IEEEdouble(), llvm::APFloat::rmNearestTiesToEven, &li); snprintf(tmp, 64, "%.17g", F.convertToDouble()); OS << "{\"k\":\"f\",\"v\":\"" << tmp << "\"" << T(E->getType()) << "}"; return; }
    if (auto *L = dyn_cast<StringLiteral>(E)) { OS << "{\"k\":\"s\",\"v\":" << (L->getCharByteWidth() == 1 ? esc(L->getString()) : "\"?wide\"") << T(E->getType()) << "}"; return; }
    if (auto *P = dyn_cast<PredefinedExpr>(E)) { expr(P->getFunctionName()); return; }
    if (auto *R = dyn_cast<DeclRefExpr>(E)) {
      const ValueDecl *D = R->getDecl(); const char *w = "l";
      if (isa<EnumConstantDecl>(D)) { w = "e"; need(cast<Decl>(D->getDeclContext())); OS << "{\"k\":\"v\",\"w\":\"e\",\"n\":" << esc(D->getName()) << ",\"v\":\""; llvm::SmallString<32> b; cast<EnumConstantDecl>(D)->getInitVal().toString(b, 10); OS << b << "\"" << T(cast<EnumDecl>(D->getDeclContext())->getIdentifier() || cast<EnumDecl>(D->getDeclContext())->getTypedefNameForAnonDecl() ? C.getTypeDeclType(cast<EnumDecl>(D->getDeclContext())) : E->getType()) << "}"; return; }
      if (isa<FunctionDecl>(D)) { w = "f"; need(D); }
      else if (isa<ParmVarDecl>(D)) w = "p";
      else if (auto *V = dyn_cast<VarDecl>(D)) { if (V->isStaticLocal()) w = "s"; else if (V->hasGlobalStorage()) { w = "g"; need(D); } }
      OS << "{\"k\":\"v\",\"w\":\"" << w << "\",\"n\":" << esc(D->getName()) << ",\"id\":" << (w[0] == 'l' || w[0] == 'p' || w[0] == 's' ? idOf(D) : 0) << T(D->getType()) << "}"; return;
    }
    if (auto *U = dyn_cast<UnaryOperator>(E)) {
      if (U->getOpcode() == UO_Extension) return expr(U->getSubExpr());
      OS << "{\"k\":\"u\",\"o\":\"" << (U->isPostfix() ? "p" : "") << UnaryOperator::getOpcodeStr(U->getOpcode()) << "\",\"x\":"; expr(U->getSubExpr()); OS << T(E->getType()) << "}"; return;
    }
    if (auto *B = dyn_cast<CompoundAssignOperator>(E)) { OS << "{\"k\":\"ca\",\"o\":\"" << BinaryOperator::getOpcodeStr(BinaryOperator::getOpForCompoundAssignment(B->getOpcode())) << "\",\"l\":"; expr(B->getLHS()); OS << ",\"r\":"; expr(B->getRHS()); OS << T(E->getType()) << ",\"ct\":" << ty(B->getComputationResultType()) << ",\"clt\":" << ty(B->getComputationLHSType()) << "}"; return; }
    if (auto *B = dyn_cast<BinaryOperator>(E)) { if (B->getOpcode() == BO_Assign) OS << "{\"k\":\"=\",\"l\":"; else OS << "{\"k\":\"b\",\"o\":\"" << B->getOpcodeStr() << "\",\"l\":"; expr(B->getLHS()); OS << ",\"r\":"; expr(B->getRHS()); OS << T(E->getType()) << "}"; return; }
    if (auto *Q = dyn_cast<ConditionalOperator>(E)) { OS << "{\"k\":\"?\",\"c\":"; expr(Q->getCond()); OS << ",\"a\":"; expr(Q->getTrueExpr()); OS << ",\"b\":"; expr(Q->getFalseExpr()); OS << T(E->getType()) << "}"; return; }
    if (auto *Q = dyn_cast<BinaryConditionalOperator>(E)) { OS << "{\"k\":\"?:\",\"c\":"; expr(Q->getCommon()); OS << ",\"b\":"; expr(Q->getFalseExpr()); OS << T(E->getType()) << "}"; return; }
    if (auto *K = dyn_cast<CallExpr>(E)) {
      OS << "{\"k\":\"call\",\"f\":"; expr(K->getCallee()); OS << ",\"a\":";
      std::vector<const Expr *> v(K->arg_begin(), K->arg_end()); list(v); OS << T(E->getType());
      OS << ",\"l\":" << lineOf(E->getBeginLoc()) << "}"; return;
    }
    if (auto *M = dyn_cast<MemberExpr>(E)) {
      auto *F = cast<FieldDecl>(M->getMemberDecl()); need(F->getParent());
      OS << "{\"k\":\"m\",\"b\":"; expr(M->getBase()); OS << ",\"n\":" << esc(F->getName()) << ",\"i\":" << F->getFieldIndex() << ",\"r\":" << esc(recName(F->getParent())) << (M->isArrow() ? ",\"p\":1" : "") << T(F->getType()) << "}"; return;
    }
    if (auto *A = dyn_cast<ArraySubscriptExpr>(E)) { OS << "{\"k\":\"[]\",\"b\":"; expr(A->getBase()); OS << ",\"x\":"; expr(A->getIdx()); OS << T(E->getType()) << "}"; return; }
    if (auto *K = dyn_cast<CastExpr>(E)) {
      CastKind ck = K->getCastKind();
      if (ck == CK_LValueToRValue || ck == CK_NoOp) {
        if (isa<ImplicitCastExpr>(E)) return expr(K->getSubExpr());
      }
      OS << "{\"k\":\"cast\",\"o\":\"" << K->getCastKindName() << "\"" << (isa<ExplicitCastExpr>(E) ? ",\"e\":1" : "") << ",\"x\":"; expr(K->getSubExpr()); OS << T(E->getType()) << "}"; return;
    }
    if (auto *S = dyn_cast<UnaryExprOrTypeTraitExpr>(E)) {
      Expr::EvalResult R; string v = "0"; if (E->EvaluateAsInt(R, C)) { llvm::SmallString<32> b; R.Val.getInt().toString(b, 10); v = b.str().str(); }
      OS << "{\"k\":\"sizeof\",\"of\":" << ty(S->getTypeOfArgument()) << ",\"v\":" << v << T(E->getType()) << "}"; return;
    }
    if (auto *O = dyn_cast<OffsetOfExpr>(E)) {
      Expr::EvalResult R; string v = "-1"; if (E->EvaluateAsInt(R, C)) { llvm::SmallString<32> b; R.Val.getInt().toString(b, 10); v = b.str().str(); }
      OS << "{\"k\":\"offsetof\",\"of\":" << ty(O->getTypeSourceInfo()->getType()) << ",\"v\":" << v << ",\"path\":[";
      for (unsigned i = 0; i < O->getNumComponents(); i++) { if (i) OS << ","; auto &N = O->getComponent(i); if (N.getKind() == OffsetOfNode::Field) OS << esc(N.getField()->getName()); else if (N.getKind() == OffsetOfNode::Array) expr(O->getIndexExpr(N.getArrayExprIndex())); else OS << "null"; }
      OS << "]" << T(E->getType()) << "}"; return;
    }
    if (auto *I = dyn_cast<InitListExpr>(E)) {
      if (I->isSyntacticForm() && I->getSemanticForm()) I = I->getSemanticForm();
      OS << "{\"k\":\"init\"" << T(I->getType());
      if (auto *RT = I->getType()->getAs<RecordType>()) {
        auto *RD = RT->getDecl();
        if (RD->isUnion()) { OS << ",\"uf\":"; auto *F = I->getInitializedFieldInUnion(); if (F) OS << esc(F->getName()) << ",\"ui\":" << F->getFieldIndex(); else OS << "null"; }
      }
      OS << ",\"x\":["; bool f = true; for (unsigned i = 0; i < I->getNumInits(); i++) { if (!f) OS << ","; f = false; expr(I->getInit(i)); } OS << "]";
      OS << "}"; return;
    }
    if (isa<ImplicitValueInitExpr>(E) || isa<NoInitExpr>(E)) { OS << "{\"k\":\"zero\"" << T(E->getType()) << "}"; return; }
    if (auto *L = dyn_cast<CompoundLiteralExpr>(E)) { OS << "{\"k\":\"clit\",\"x\":"; expr(L->getInitializer()); OS << T(E->getType()) << "}"; return; }
    if (auto *S = dyn_cast<StmtExpr>(E)) { OS << "{\"k\":\"stmtexpr\",\"x\":"; stmt(S->getSubStmt()); OS << T(E->getType()) << "}"; return; }
    if (auto *V = dyn_cast<VAArgExpr>(E)) { OS << "{\"k\":\"va_arg\",\"x\":"; expr(V->getSubExpr()); OS << T(E->getType()) << "}"; return; }
    if (auto *A = dyn_cast<AtomicExpr>(E)) { OS << "{\"k\":\"unk\",\"n\":\"AtomicExpr\"" << T(E->getType()) << "}"; return; }
    if (isa<AddrLabelExpr>(E)) { OS << "{\"k\":\"unk\",\"n\":\"AddrLabel\"" << T(E->getType()) << "}"; return; }
    Expr::EvalResult R;
    if (E->EvaluateAsInt(R, C)) { llvm::SmallString<32> b; R.Val.getInt().toString(b, 10); OS << "{\"k\":\"i\",\"v\":\"" << b << "\"" << T(E->getType()) << "}"; return; }
    llvm::errs() << "unhandled expr " << E->getStmtClassName() << " at " << E->getBeginLoc().printToString(SM) << "\n";
    OS << "{\"k\":\"unk\",\"n\":" << esc(E->getStmtClassName()) << T(E->getType()) << "}";
  }

  void var(const VarDecl *V) {
    OS << "{\"n\":" << esc(V->getName()) << ",\"id\":" << idOf(V) << T(V->getType());
    if (V->isStaticLocal() || V->getStorageClass() == SC_Static) OS << ",\"st\":1";
    if (V->getStorageClass() == SC_Extern) OS << ",\"ex\":1";
    if (V->getType().isConstQualified()) OS << ",\"const\":1";
    if (V->getInit()) { OS << ",\"init\":"; expr(V->getInit()); }
    OS << ",\"l\":" << lineOf(V->getLocation()) << "}";
  }

  void stmts(Stmt::const_child_range R) { OS << "["; bool f = true; for (auto *s : R) { if (!f) OS << ","; f = false; stmt(s); } OS << "]"; }
  void head(const char *k, const Stmt *S) { OS << "{\"k\":\"" << k << "\",\"l\":" << lineOf(S->getBeginLoc()) << ",\"el\":" << lineOf(S->getEndLoc()); }

  void stmt(const Stmt *S) {
    if (!S) { OS << "null"; return; }
    if (auto *B = dyn_cast<CompoundStmt>(S)) { head("{", S); OS << ",\"x\":"; stmts(B->children()); OS << "}"; return; }
    if (auto *I = dyn_cast<IfStmt>(S)) { head("if", S); OS << ",\"c\":"; expr(I->getCond()); OS << ",\"a\":"; stmt(I->getThen()); OS << ",\"b\":"; stmt(I->getElse()); OS << "}"; return; }
    if (auto *W = dyn_cast<WhileStmt>(S)) { head("while", S); OS << ",\"c\":"; expr(W->getCond()); OS << ",\"x\":"; stmt(W->getBody()); OS << "}"; return; }
    if (auto *D = dyn_cast<DoStmt>(S)) { head("do", S); OS << ",\"c\":"; expr(D->getCond()); OS << ",\"x\":"; stmt(D->getBody()); OS << (D->getBeginLoc().isMacroID() ? ",\"m\":1" : "") << "}"; return; }
    if (auto *F = dyn_cast<ForStmt>(S)) { head("for", S); OS << ",\"i\":"; stmt(F->getInit()); OS << ",\"c\":"; expr(F->getCond()); OS << ",\"n\":"; expr(F->getInc()); OS << ",\"x\":"; stmt(F->getBody()); OS << "}"; return; }
    if (auto *R = dyn_cast<ReturnStmt>(S)) { head("ret", S); OS << ",\"x\":"; expr(R->getRetValue()); OS << "}"; return; }
    if (isa<BreakStmt>(S)) { head("break", S); OS << "}"; return; }
    if (isa<ContinueStmt>(S)) { head("continue", S); OS << "}"; return; }
    if (isa<NullStmt>(S)) { head(";", S); OS << "}"; return; }
    if (auto *W = dyn_cast<SwitchStmt>(S)) { head("switch", S); OS << ",\"c\":"; expr(W->getCond()); OS << ",\"x\":"; stmt(W->getBody()); OS << "}"; return; }
    if (auto *K = dyn_cast<CaseStmt>(S)) { head("case", S); OS << ",\"v\":"; expr(K->getLHS()); if (K->getRHS()) { OS << ",\"hi\":"; expr(K->getRHS()); } OS << ",\"x\":"; stmt(K->getSubStmt()); OS << "}"; return; }
    if (auto *K = dyn_cast<DefaultStmt>(S)) { head("default", S); OS << ",\"x\":"; stmt(K->getSubStmt()); OS << "}"; return; }
    if (auto *L = dyn_cast<LabelStmt>(S)) { head("label", S); OS << ",\"n\":" << esc(L->getName()) << ",\"x\":"; stmt(L->getSubStmt()); OS << "}"; return; }
    if (auto *G = dyn_cast<GotoStmt>(S)) { head("goto", S); OS << ",\"n\":" << esc(G->getLabel()->getName()) << "}"; return; }
    if (auto *A = dyn_cast<AttributedStmt>(S)) return stmt(A->getSubStmt());
    if (auto *D = dyn_cast<DeclStmt>(S)) {
      head("decl", S); OS << ",\"x\":["; bool f = true;
      for (auto *d : D->decls()) if (auto *V = dyn_cast<VarDecl>(d)) { if (V->getStorageClass() == SC_Extern) { need(V); continue; } if (!f) OS << ","; f = false; var(V); }
      OS << "]}"; return;
    }
    if (auto *E = dyn_cast<Expr>(S)) { head("e", S); OS << ",\"x\":"; expr(E); OS << "}"; return; }
    if (isa<GCCAsmStmt>(S)) { head(";", S); OS << ",\"asm\":1}"; return; }
    llvm::errs() << "unhandled stmt " << S->getStmtClassName() << "\n"; OS << "null";
  }

  void record(const RecordDecl *R0) {
    const RecordDecl *R = R0->getDefinition(); string n = recName(R0);
    OS << "{\"k\":\"rec\",\"n\":" << esc(n);
    if (!R) { OS << ",\"opaque\":1}"; return; }
    OS << ",\"file\":" << esc(fileOf(R->getLocation())) << ",\"l\":" << lineOf(R->getLocation());
    if (R->isUnion()) OS << ",\"u\":1";
    if (auto *P = dyn_cast<RecordDecl>(R->getDeclContext())) OS << ",\"parent\":" << esc(recName(P));
    const ASTRecordLayout &L = C.getASTRecordLayout(R);
    OS << ",\"size\":" << L.getSize().getQuantity() << ",\"align\":" << L.getAlignment().getQuantity() << ",\"f\":[";
    bool f = true;
    for (auto *F : R->fields()) {
      if (!f) OS << ","; f = false;
      OS << "{\"n\":" << esc(F->getName()) << T(F->getType()) << ",\"o\":" << L.getFieldOffset(F->getFieldIndex()) << ",\"l\":" << lineOf(F->getLocation());
      if (F->isBitField()) OS << ",\"bw\":" << F->getBitWidthValue(C);
      if (F->isAnonymousStructOrUnion()) OS << ",\"anon\":1";
      OS << "}";
    }
    OS << "]}";
  }

  void func(const FunctionDecl *F) {
    const FunctionDecl *Def = nullptr; F->hasBody(Def);
    const FunctionDecl *D = Def ? Def : F;
    OS << "{\"k\":\"fn\",\"n\":" << esc(D->getName()) << T(D->getType()) << ",\"file\":" << esc(fileOf(D->getLocation())) << ",\"l\":" << lineOf(D->getBeginLoc()) << ",\"el\":" << lineOf(D->getEndLoc());
    if (const FunctionDecl *Fst = D->getFirstDecl()) OS << ",\"decl\":" << esc(fileOf(Fst->getLocation()));
    if (D->getStorageClass() == SC_Static) OS << ",\"st\":1";
    if (D->isInlineSpecified()) OS << ",\"inl\":1";
    if (D->isNoReturn()) OS << ",\"nr\":1";
    if (D->isVariadic()) OS << ",\"va\":1";
    OS << ",\"ret\":" << ty(D->getReturnType()) << ",\"p\":[";
    bool f = true;
    for (auto *P : D->parameters()) { if (!f) OS << ","; f = false; OS << "{\"n\":" << esc(P->getName()) << ",\"id\":" << idOf(P) << T(P->getType()) << "}"; }
    OS << "]";
    bool inMain = Def != nullptr;
    if (inMain) { OS << ",\"body\":"; stmt(Def->getBody()); }
    OS << "}";
  }

  void run(TranslationUnitDecl *TU) {
    OS << "{\"decls\":[\n"; bool first = true;
    auto sep = [&] { if (!first) OS << ",\n"; first = false; };
    for (Decl *D : TU->decls()) {
      SourceLocation L = SM.getExpansionLoc(D->getLocation());
      bool main = SM.isInMainFile(L);
      // files that are #included as text (gram bodies, *.funcs.c) count as part of the main file
      llvm::StringRef fn = SM.getFilename(L); bool inc = fn.ends_with(".c") && !main;
      // so do functions and tables that a header defines for the one file that includes it
      if (!main && !inc) {
        if (auto *F = dyn_cast<FunctionDecl>(D)) { if (F->doesThisDeclarationHaveABody() && !F->isInlined() && F->isExternallyVisible()) need(F); }
        else if (auto *V = dyn_cast<VarDecl>(D)) { if (V->isThisDeclarationADefinition() == VarDecl::Definition && V->isExternallyVisible()) need(V); }
        continue;
      }
      if (auto *F = dyn_cast<FunctionDecl>(D)) { if (F->doesThisDeclarationHaveABody()) need(F); }
      else if (auto *V = dyn_cast<VarDecl>(D)) { if (V->isThisDeclarationADefinition() != VarDecl::DeclarationOnly) need(V); }
      else if (auto *T = dyn_cast<TagDecl>(D)) { if (T->isCompleteDefinition()) need(T); }
      else if (auto *T = dyn_cast<TypedefDecl>(D)) need(T);
    }
    while (!work.empty()) {
      const Decl *D = work.front(); work.pop_front();
      if (auto *F = dyn_cast<FunctionDecl>(D)) { sep(); func(F); }
      else if (auto *V = dyn_cast<VarDecl>(D)) {
        const VarDecl *Df = V->getDefinition(); if (!Df) Df = V->getActingDefinition(); 
        const VarDecl *U = Df ? Df : V; sep();
        OS << "{\"k\":\"var\",\"file\":" << esc(fileOf(U->getLocation())) << ",\"decl\":" << esc(fileOf(V->getFirstDecl()->getLocation())) << (Df ? ",\"def\":1" : "") << ",\"v\":"; var(U); OS << "}";
      }
      else if (auto *R = dyn_cast<RecordDecl>(D)) { sep(); record(R); }
      else if (auto *E = dyn_cast<EnumDecl>(D)) {
        sep(); const EnumDecl *Ed = E->getDefinition(); if (!Ed) Ed = E;
        OS << "{\"k\":\"enum\",\"n\":" << esc(recName(E)) << ",\"file\":" << esc(fileOf(Ed->getLocation())) << ",\"l\":" << lineOf(Ed->getLocation()) << ",\"x\":["; bool f = true;
        for (auto *c : Ed->enumerators()) { if (!f) OS << ","; f = false; llvm::SmallString<32> b; c->getInitVal().toString(b, 10); OS << "[" << esc(c->getName()) << "," << b << "]"; } OS << "]}";
      }
      else if (auto *T = dyn_cast<TypedefNameDecl>(D)) { sep(); int u = ty(T->getUnderlyingType()); OS << "{\"k\":\"td\",\"n\":" << esc(T->getName()) << ",\"t\":" << u << ",\"file\":" << esc(fileOf(T->getLocation())) << ",\"l\":" << lineOf(T->getLocation()) << "}"; }
    }
    OS << "\n],\"types\":[\n"; for (size_t i = 0; i < types.size(); i++) OS << (i ? ",\n" : "") << types[i];
    OS << "\n],\"comments\":[\n"; for (size_t i = 0; i < Comments.size(); i++) OS << (i ? ",\n" : "") << "[" << Comments[i].line << "," << Comments[i].end << "," << Comments[i].col << "," << esc(Comments[i].text) << "]";
    OS << "\n]}\n";
  }
};

class Consumer : public ASTConsumer {
  CompilerInstance &CI;
public:
  Consumer(CompilerInstance &ci) : CI(ci) {}
  void HandleTranslationUnit(ASTContext &C) override {
    if (C.getDiagnostics().hasErrorOccurred()) { llvm::errs() << "errors, no output\n"; return; }
    std::error_code EC; llvm::raw_fd_ostream OS(OutPath, EC);
    Dumper(C, CI.getPreprocessor(), OS).run(C.getTranslationUnitDecl());
  }
};
class Action : public ASTFrontendAction {
  CommentSink Sink;
public:
  std::unique_ptr<ASTConsumer> CreateASTConsumer(CompilerInstance &CI, llvm::StringRef) override {
    CI.getPreprocessor().addCommentHandler(&Sink);
    return std::make_unique<Consumer>(CI);
  }
};

int main(int argc, const char **argv) {
  // extract <out.json> <file.c> [clang flags...]
  OutPath = argv[1]; string file = argv[2];
  std::vector<string> args; for (int i = 3; i < argc; i++) args.push_back(argv[i]);
  tooling::FixedCompilationDatabase DB(".", args);
  tooling::ClangTool Tool(DB, {file});
  return Tool.run(tooling::newFrontendActionFactory<Action>().get());
}
