// VisualPaper API extractor.
// paper-api の jar と javadoc jar から、エディタ用の API メタデータ(JSON.gz)を作る。
// 依存なし。JDK 25 以上の java.lang.classfile を使う。
//
// 使い方:
//   java tools/api-extractor/Extractor.java <paper-api のバージョン> <出力フォルダ>
// 例:
//   java tools/api-extractor/Extractor.java 1.21.11-R0.1-SNAPSHOT app/public/api

import java.io.*;
import java.lang.classfile.*;
import java.lang.classfile.attribute.*;
import java.lang.constant.ClassDesc;
import java.lang.reflect.AccessFlag;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.regex.*;
import java.util.zip.*;

public class Extractor {

    static final String PAPER_REPO = "https://repo.papermc.io/repository/maven-public/";
    static final String CENTRAL = "https://repo1.maven.org/maven2/";
    static final Path CACHE = Path.of("tools/api-extractor/cache");
    static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build();

    /** API として出す JDK のクラス(よく使うものだけ)。 */
    static final List<String> JDK_CLASSES = List.of(
            "java/lang/Object", "java/lang/String", "java/lang/CharSequence", "java/lang/Number", "java/lang/Integer",
            "java/lang/Long", "java/lang/Double", "java/lang/Float", "java/lang/Short", "java/lang/Byte",
            "java/lang/Boolean", "java/lang/Character", "java/lang/Math", "java/lang/Iterable", "java/lang/Comparable",
            "java/lang/Enum", "java/lang/Runnable", "java/lang/Throwable", "java/lang/Exception", "java/lang/Record",
            "java/util/Collection", "java/util/List", "java/util/ArrayList", "java/util/Set", "java/util/HashSet",
            "java/util/Map", "java/util/Map$Entry", "java/util/HashMap", "java/util/UUID", "java/util/Optional",
            "java/util/Random", "java/util/Collections", "java/util/Iterator",
            "java/util/function/Consumer", "java/util/function/Function", "java/util/function/Predicate",
            "java/util/function/Supplier", "java/time/Duration", "java/time/Instant");

    /** paper-api が公開している adventure のうち、API として出すもの。 */
    static final List<String> ADVENTURE_ARTIFACTS = List.of(
            "adventure-api", "adventure-key", "adventure-text-minimessage", "adventure-text-serializer-plain",
            "adventure-text-serializer-legacy");

    public static void main(String[] args) throws Exception {
        if (args.length < 2) {
            System.err.println("usage: java Extractor.java <paper-api version> <output dir>");
            System.exit(1);
        }
        String version = args[0];
        Path outDir = Path.of(args[1]);
        Files.createDirectories(CACHE);
        Files.createDirectories(outDir);

        Path apiJar = downloadPaper(version, null);
        Path docJar = downloadPaper(version, "javadoc");
        String pom = Files.readString(downloadPaper(version, "pom"));

        Map<String, ClassInfo> classes = new TreeMap<>();
        int classMajor = readJar(apiJar, classes, "paper");
        readJavadoc(docJar, classes);

        Matcher bom = Pattern.compile("<artifactId>adventure-bom</artifactId>\\s*<version>([^<]+)</version>").matcher(pom);
        if (bom.find()) {
            String adv = bom.group(1);
            for (String artifact : ADVENTURE_ARTIFACTS) {
                String base = CENTRAL + "net/kyori/" + artifact + "/" + adv + "/" + artifact + "-" + adv;
                readJar(download(base + ".jar"), classes, "adventure");
                try {
                    readJavadoc(download(base + "-javadoc.jar"), classes);
                } catch (IOException e) {
                    System.err.println("javadoc なし: " + artifact);
                }
            }
        } else {
            System.err.println("adventure-bom のバージョンが pom から見つかりません");
        }
        readJdk(classes);

        markEvents(classes);
        markCheckedThrows(classes);

        int javaVersion = classMajor - 44;
        String label = version.replace("-R0.1-SNAPSHOT", "").replaceAll("\\.build\\..*", "");
        StringBuilder json = new StringBuilder();
        json.append("{\"label\":").append(q(label))
                .append(",\"paperVersion\":").append(q(version))
                .append(",\"javaVersion\":").append(javaVersion)
                .append(",\"classes\":{");
        boolean first = true;
        for (ClassInfo c : classes.values()) {
            if (!c.isPublic) continue;
            if (!first) json.append(',');
            first = false;
            json.append(q(c.name)).append(':');
            c.writeJson(json);
        }
        json.append("}}");

        Path out = outDir.resolve(label + ".json.gz");
        try (OutputStream os = new GZIPOutputStream(Files.newOutputStream(out))) {
            os.write(json.toString().getBytes(StandardCharsets.UTF_8));
        }
        updateIndex(outDir, label, version, javaVersion);
        long events = classes.values().stream().filter(c -> c.isEvent).count();
        System.out.printf("%s: クラス %d 個 (イベント %d 個), Java %d -> %s (%d KB)%n",
                label, classes.size(), events, javaVersion, out, Files.size(out) / 1024);
    }

    // ---------- ダウンロード ----------

    static Path downloadPaper(String version, String classifier) throws Exception {
        String base = PAPER_REPO + "io/papermc/paper/paper-api/" + version + "/";
        String fileVersion = version;
        if (version.endsWith("-SNAPSHOT")) {
            String meta = new String(Files.readAllBytes(download(base + "maven-metadata.xml", "paper-api-" + version + "-metadata.xml")));
            Matcher m = Pattern.compile("<timestamp>([^<]+)</timestamp>\\s*<buildNumber>([^<]+)</buildNumber>").matcher(meta);
            if (!m.find()) throw new IOException("snapshot metadata が読めません");
            fileVersion = version.replace("SNAPSHOT", m.group(1) + "-" + m.group(2));
        }
        String file = "paper-api-" + fileVersion
                + (classifier == null || classifier.equals("pom") ? "" : "-" + classifier)
                + ("pom".equals(classifier) ? ".pom" : ".jar");
        return download(base + file);
    }

    static Path download(String url) throws Exception {
        return download(url, url.substring(url.lastIndexOf('/') + 1));
    }

    static Path download(String url, String cacheName) throws Exception {
        Path target = CACHE.resolve(cacheName);
        if (Files.exists(target) && !cacheName.endsWith("metadata.xml")) return target;
        System.out.println("取得: " + url);
        HttpResponse<Path> res = HTTP.send(HttpRequest.newBuilder(URI.create(url)).build(),
                HttpResponse.BodyHandlers.ofFile(target));
        if (res.statusCode() != 200) {
            Files.deleteIfExists(target);
            throw new IOException("HTTP " + res.statusCode() + ": " + url);
        }
        return target;
    }

    // ---------- クラスファイル ----------

    static int readJar(Path jar, Map<String, ClassInfo> classes, String origin) throws IOException {
        int major = 0;
        try (ZipFile zip = new ZipFile(jar.toFile())) {
            for (ZipEntry e : Collections.list(zip.entries())) {
                String n = e.getName();
                if (!n.endsWith(".class") || n.endsWith("module-info.class") || n.endsWith("package-info.class")
                        || n.startsWith("META-INF/")) continue;
                try (InputStream in = zip.getInputStream(e)) {
                    ClassModel model = ClassFile.of().parse(in.readAllBytes());
                    major = Math.max(major, model.majorVersion());
                    ClassInfo info = ClassInfo.from(model, origin);
                    if (info != null) classes.put(info.name, info);
                }
            }
        }
        return major;
    }

    static void readJdk(Map<String, ClassInfo> classes) throws IOException {
        FileSystem jrt = FileSystems.getFileSystem(URI.create("jrt:/"));
        for (String internal : JDK_CLASSES) {
            Path p = jrt.getPath("/modules/java.base/" + internal + ".class");
            ClassInfo info = ClassInfo.from(ClassFile.of().parse(Files.readAllBytes(p)), "jdk");
            if (info != null) classes.put(info.name, info);
        }
    }

    static String binaryToName(String internal) {
        return internal.replace('/', '.').replace('$', '.');
    }

    static String descToType(ClassDesc d) {
        if (d.isArray()) return descToType(d.componentType()) + "[]";
        if (d.isPrimitive()) return d.displayName();
        String ds = d.descriptorString();
        return binaryToName(ds.substring(1, ds.length() - 1));
    }

    static String sigToType(Signature s) {
        return switch (s) {
            case Signature.BaseTypeSig b -> ClassDesc.ofDescriptor(String.valueOf(b.baseType())).displayName();
            case Signature.TypeVarSig t -> t.identifier();
            case Signature.ArrayTypeSig a -> sigToType(a.componentSignature()) + "[]";
            case Signature.ClassTypeSig c -> {
                StringBuilder sb = new StringBuilder();
                if (c.outerType().isPresent()) {
                    sb.append(stripArgs(sigToType(c.outerType().get()))).append('.').append(c.className().replace('$', '.'));
                } else {
                    sb.append(binaryToName(c.className()));
                }
                if (!c.typeArgs().isEmpty()) {
                    StringJoiner j = new StringJoiner(",", "<", ">");
                    for (Signature.TypeArg arg : c.typeArgs()) {
                        j.add(switch (arg) {
                            case Signature.TypeArg.Unbounded u -> "?";
                            case Signature.TypeArg.Bounded b -> switch (b.wildcardIndicator()) {
                                case NONE -> sigToType(b.boundType());
                                case EXTENDS -> "? extends " + sigToType(b.boundType());
                                case SUPER -> "? super " + sigToType(b.boundType());
                            };
                        });
                    }
                    sb.append(j);
                }
                yield sb.toString();
            }
        };
    }

    static String stripArgs(String type) {
        int i = type.indexOf('<');
        return i < 0 ? type : type.substring(0, i);
    }

    // ---------- javadoc ----------

    static final Pattern CLASS_DESC = Pattern.compile(
            "<section class=\"class-description\"[\\s\\S]*?<div class=\"block\">([\\s\\S]*?)</div>");
    static final Pattern MEMBER_SECTION = Pattern.compile(
            "<section class=\"detail\" id=\"([^\"]+)\">([\\s\\S]*?)</section>");
    static final Pattern BLOCK = Pattern.compile("<div class=\"block\">([\\s\\S]*?)</div>");
    static final Pattern PARAMS = Pattern.compile("<span class=\"parameters\">\\(([\\s\\S]*?)\\)</span>");

    static void readJavadoc(Path jar, Map<String, ClassInfo> classes) throws IOException {
        try (ZipFile zip = new ZipFile(jar.toFile())) {
            for (ZipEntry e : Collections.list(zip.entries())) {
                String n = e.getName();
                if (!n.endsWith(".html") || n.contains("-") || n.startsWith("index") || n.contains("/class-use/")) continue;
                String name = n.substring(0, n.length() - 5).replace('/', '.');
                ClassInfo c = classes.get(name);
                if (c == null) continue;
                String html;
                try (InputStream in = zip.getInputStream(e)) {
                    html = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                }
                Matcher cd = CLASS_DESC.matcher(html);
                if (cd.find()) c.doc = summary(cd.group(1));
                Matcher sec = MEMBER_SECTION.matcher(html);
                while (sec.find()) {
                    String id = sec.group(1);
                    String body = sec.group(2);
                    Matcher b = BLOCK.matcher(body);
                    String doc = b.find() ? summary(b.group(1)) : null;
                    if (id.contains("(")) {
                        String simple = id.substring(0, id.indexOf('('));
                        String key = id.replace("%5B%5D", "[]").replace("&lt;", "<");
                        Member m = c.findByJavadocId(simple.equals("&lt;init&gt;") || simple.equals("<init>") ? "<init>" : simple, key);
                        if (m == null) continue;
                        if (doc != null) m.doc = doc;
                        Matcher p = PARAMS.matcher(body);
                        if (p.find()) {
                            List<String> names = paramNames(p.group(1));
                            if (names.size() == m.params.size()) {
                                for (int i = 0; i < names.size(); i++) m.params.get(i)[0] = names.get(i);
                            }
                        }
                    } else {
                        Member f = c.fields.stream().filter(x -> x.name.equals(id)).findFirst().orElse(null);
                        if (f != null && doc != null) f.doc = doc;
                    }
                }
            }
        }
    }

    static List<String> paramNames(String raw) {
        String text = stripTags(raw).replace('\u00a0', ' ');
        List<String> names = new ArrayList<>();
        int depth = 0;
        StringBuilder cur = new StringBuilder();
        for (char ch : text.toCharArray()) {
            if (ch == '<') depth++;
            if (ch == '>') depth--;
            if (ch == ',' && depth == 0) {
                names.add(lastWord(cur.toString()));
                cur.setLength(0);
            } else {
                cur.append(ch);
            }
        }
        if (!cur.toString().isBlank()) names.add(lastWord(cur.toString()));
        return names;
    }

    static String lastWord(String s) {
        String[] parts = s.trim().split("\\s+");
        return parts[parts.length - 1];
    }

    static String stripTags(String html) {
        return html.replaceAll("<[^>]+>", "")
                .replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
                .replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ");
    }

    static String summary(String html) {
        String text = stripTags(html).replaceAll("\\s+", " ").trim();
        int dot = text.indexOf(". ");
        if (dot > 0) text = text.substring(0, dot + 1);
        if (text.length() > 400) text = text.substring(0, 400) + "…";
        return text.isEmpty() ? null : text;
    }

    // ---------- イベント判定 ----------

    /** throws に検査例外(RuntimeException・Error 以外)を含むメソッド・コンストラクタに印を付ける。 */
    static void markCheckedThrows(Map<String, ClassInfo> classes) {
        for (ClassInfo c : classes.values()) {
            for (List<Member> list : List.of(c.methods, c.ctors)) {
                for (Member m : list) {
                    m.throwsChecked = m.throwsTypes.stream().anyMatch(t -> isChecked(t, classes, 0));
                }
            }
        }
    }

    static boolean isChecked(String name, Map<String, ClassInfo> classes, int depth) {
        if (name.equals("java.lang.RuntimeException") || name.equals("java.lang.Error")) return false;
        if (name.equals("java.lang.Exception") || name.equals("java.lang.Throwable") || depth > 30) return true;
        ClassInfo c = classes.get(name);
        if (c != null && !c.supers.isEmpty()) {
            String sup = c.supers.get(0);
            int lt = sup.indexOf('<');
            return isChecked(lt >= 0 ? sup.substring(0, lt) : sup, classes, depth + 1);
        }
        try {
            Class<?> k = Class.forName(name, false, ClassLoader.getPlatformClassLoader());
            return !RuntimeException.class.isAssignableFrom(k) && !Error.class.isAssignableFrom(k);
        } catch (ClassNotFoundException e) {
            return true; // わからないときは検査例外とみなす(安全側)
        }
    }

    static void markEvents(Map<String, ClassInfo> classes) {
        // Bukkit はイベントのクラスか、その親クラスのどれかにある static getHandlerList() を使って登録する。
        // そのため BlockBreakEvent のように自分では持たず親から受け継ぐものもイベントとして扱う。
        for (ClassInfo c : classes.values()) {
            if (c.kind != 'c' || !c.isPublic) continue;
            boolean own = c.methods.stream().anyMatch(m -> m.isStatic && m.name.equals("getHandlerList"));
            if (c.isAbstract && !own) continue;
            boolean hasHandlerList = own;
            ClassInfo cur = c;
            while (!hasHandlerList && cur != null && !cur.supers.isEmpty()) {
                String parent = stripArgs(cur.supers.get(0));
                if (parent.equals("org.bukkit.event.Event")) break;
                cur = classes.get(parent);
                if (cur != null) hasHandlerList = cur.methods.stream().anyMatch(m -> m.isStatic && m.name.equals("getHandlerList"));
            }
            if (!hasHandlerList) continue;
            Set<String> ancestors = ancestors(c.name, classes);
            if (ancestors.contains("org.bukkit.event.Event")) {
                c.isEvent = true;
                c.isCancellable = ancestors.contains("org.bukkit.event.Cancellable");
            }
        }
    }

    static Set<String> ancestors(String name, Map<String, ClassInfo> classes) {
        Set<String> out = new LinkedHashSet<>();
        Deque<String> queue = new ArrayDeque<>(List.of(name));
        while (!queue.isEmpty()) {
            ClassInfo c = classes.get(queue.poll());
            if (c == null) continue;
            for (String s : c.supers) {
                String erased = stripArgs(s);
                if (out.add(erased)) queue.add(erased);
            }
        }
        return out;
    }

    // ---------- モデル ----------

    static class Member {
        String name;
        String type;           // 戻り値 / フィールドの型
        List<String[]> params = new ArrayList<>();  // [名前, 型]
        List<String> erasedParams = new ArrayList<>();
        List<String> typeParams = new ArrayList<>();
        boolean isStatic, isDeprecated, isEnumConstant;
        boolean throwsChecked; // 検査例外を投げると宣言している(Java ではそのまま呼べない)
        List<String> throwsTypes = new ArrayList<>();
        String doc;
    }

    static class ClassInfo {
        String name, origin, doc;
        char kind;  // c=class i=interface e=enum r=record a=annotation
        boolean isPublic, isAbstract, isDeprecated, isEvent, isCancellable, isInnerNonStatic;
        List<String> typeParams = new ArrayList<>();
        List<String> supers = new ArrayList<>();
        List<Member> methods = new ArrayList<>(), fields = new ArrayList<>(), ctors = new ArrayList<>();

        static ClassInfo from(ClassModel model, String origin) {
            ClassInfo c = new ClassInfo();
            c.origin = origin;
            String internal = model.thisClass().asInternalName();
            c.name = binaryToName(internal);
            var flags = model.flags();
            c.isPublic = flags.has(AccessFlag.PUBLIC);
            // ネストクラスの実際の公開範囲は InnerClasses 属性にある
            for (var attr : model.findAttributes(Attributes.innerClasses())) {
                for (InnerClassInfo ic : attr.classes()) {
                    if (ic.innerClass().asInternalName().equals(internal)) {
                        c.isPublic = ic.has(AccessFlag.PUBLIC);
                        c.isInnerNonStatic = !ic.has(AccessFlag.STATIC) && !flags.has(AccessFlag.INTERFACE);
                    }
                }
            }
            if (internal.matches(".*\\$\\d.*")) return null; // 匿名クラス
            c.isAbstract = flags.has(AccessFlag.ABSTRACT);
            c.kind = flags.has(AccessFlag.ANNOTATION) ? 'a' : flags.has(AccessFlag.INTERFACE) ? 'i'
                    : flags.has(AccessFlag.ENUM) ? 'e'
                    : model.superclass().map(s -> s.asInternalName().equals("java/lang/Record")).orElse(false) ? 'r' : 'c';
            c.isDeprecated = model.findAttribute(Attributes.deprecated()).isPresent() || hasDeprecatedAnnotation(model);

            var sig = model.findAttribute(Attributes.signature());
            if (sig.isPresent()) {
                ClassSignature cs = sig.get().asClassSignature();
                cs.typeParameters().forEach(tp -> c.typeParams.add(tp.identifier()));
                if (!(c.kind == 'i')) c.supers.add(sigToType(cs.superclassSignature()));
                cs.superinterfaceSignatures().forEach(s -> c.supers.add(sigToType(s)));
            } else {
                if (c.kind != 'i') model.superclass().ifPresent(s -> c.supers.add(binaryToName(s.asInternalName())));
                model.interfaces().forEach(i -> c.supers.add(binaryToName(i.asInternalName())));
            }
            c.supers.removeIf(s -> s.equals("java.lang.Object") && c.kind == 'i');

            for (MethodModel m : model.methods()) {
                var mf = m.flags();
                if (!(mf.has(AccessFlag.PUBLIC) || (mf.has(AccessFlag.PROTECTED) && false))) continue;
                if (mf.has(AccessFlag.SYNTHETIC) || mf.has(AccessFlag.BRIDGE)) continue;
                String name = m.methodName().stringValue();
                if (name.equals("<clinit>")) continue;
                Member mem = new Member();
                mem.name = name;
                mem.isStatic = mf.has(AccessFlag.STATIC);
                mem.isDeprecated = m.findAttribute(Attributes.deprecated()).isPresent() || hasDeprecatedAnnotation(m);
                var desc = m.methodTypeSymbol();
                List<ClassDesc> erased = new ArrayList<>(desc.parameterList());
                if (name.equals("<init>") && c.isInnerNonStatic && !erased.isEmpty()) erased.remove(0);
                erased.forEach(p -> mem.erasedParams.add(descToType(p)));
                var msig = m.findAttribute(Attributes.signature());
                List<String> ptypes = new ArrayList<>();
                if (msig.isPresent()) {
                    MethodSignature ms = msig.get().asMethodSignature();
                    ms.typeParameters().forEach(tp -> mem.typeParams.add(tp.identifier()));
                    ms.arguments().forEach(a -> ptypes.add(sigToType(a)));
                    mem.type = sigToType(ms.result());
                } else {
                    mem.type = descToType(desc.returnType());
                }
                if (ptypes.size() != mem.erasedParams.size()) {
                    ptypes.clear();
                    ptypes.addAll(mem.erasedParams);
                }
                m.findAttribute(Attributes.exceptions()).ifPresent(ex ->
                        ex.exceptions().forEach(e -> mem.throwsTypes.add(binaryToName(e.asInternalName()))));
                boolean varargs = mf.has(AccessFlag.VARARGS);
                for (int i = 0; i < ptypes.size(); i++) {
                    String t = ptypes.get(i);
                    if (varargs && i == ptypes.size() - 1 && t.endsWith("[]")) t = t.substring(0, t.length() - 2) + "...";
                    mem.params.add(new String[]{"arg" + i, t});
                }
                if (name.equals("<init>")) {
                    if (!c.isAbstract && c.kind == 'c') c.ctors.add(mem);
                } else {
                    c.methods.add(mem);
                }
            }
            for (FieldModel f : model.fields()) {
                var ff = f.flags();
                if (!ff.has(AccessFlag.PUBLIC) || ff.has(AccessFlag.SYNTHETIC)) continue;
                Member mem = new Member();
                mem.name = f.fieldName().stringValue();
                mem.isStatic = ff.has(AccessFlag.STATIC);
                mem.isEnumConstant = ff.has(AccessFlag.ENUM);
                mem.isDeprecated = f.findAttribute(Attributes.deprecated()).isPresent() || hasDeprecatedAnnotation(f);
                var fsig = f.findAttribute(Attributes.signature());
                mem.type = fsig.isPresent() ? sigToType(fsig.get().asTypeSignature()) : descToType(f.fieldTypeSymbol());
                c.fields.add(mem);
            }
            return c;
        }

        static boolean hasDeprecatedAnnotation(AttributedElement el) {
            return el.findAttribute(Attributes.runtimeVisibleAnnotations())
                    .map(a -> a.annotations().stream().anyMatch(an -> an.classSymbol().descriptorString().equals("Ljava/lang/Deprecated;")))
                    .orElse(false);
        }

        Member findByJavadocId(String simple, String id) {
            List<Member> pool = simple.equals("<init>") || simple.equals(simpleName()) ? ctors : methods;
            String args = id.substring(id.indexOf('(') + 1, id.lastIndexOf(')'));
            List<String> want = args.isEmpty() ? List.of() : Arrays.asList(args.split(","));
            for (Member m : pool) {
                if (pool == methods && !m.name.equals(simple)) continue;
                if (m.erasedParams.size() != want.size()) continue;
                boolean ok = true;
                for (int i = 0; i < want.size(); i++) {
                    String w = want.get(i).replace("...", "[]");
                    String have = m.erasedParams.get(i);
                    if (!(have.equals(w) || have.endsWith("." + w) || stripArgs(have).equals(stripArgs(w)))) {
                        ok = false;
                        break;
                    }
                }
                if (ok) return m;
            }
            return null;
        }

        String simpleName() {
            return name.substring(name.lastIndexOf('.') + 1);
        }

        void writeJson(StringBuilder sb) {
            sb.append("{\"k\":\"").append(kind).append('"');
            sb.append(",\"o\":").append(q(origin));
            if (isAbstract && kind == 'c') sb.append(",\"abs\":1");
            if (isDeprecated) sb.append(",\"dep\":1");
            if (isEvent) sb.append(",\"ev\":1");
            if (isCancellable) sb.append(",\"cancel\":1");
            if (doc != null) sb.append(",\"doc\":").append(q(doc));
            if (!typeParams.isEmpty()) sb.append(",\"tp\":").append(qList(typeParams));
            if (!supers.isEmpty()) sb.append(",\"sup\":").append(qList(supers));
            if (!methods.isEmpty()) sb.append(",\"m\":").append(members(methods));
            if (!fields.isEmpty()) sb.append(",\"f\":").append(members(fields));
            if (!ctors.isEmpty()) sb.append(",\"c\":").append(members(ctors));
            sb.append('}');
        }

        static String members(List<Member> list) {
            StringJoiner j = new StringJoiner(",", "[", "]");
            for (Member m : list) {
                StringBuilder sb = new StringBuilder("{\"n\":").append(q(m.name));
                if (m.type != null && !m.type.equals("void")) sb.append(",\"t\":").append(q(m.type));
                if (!m.params.isEmpty()) {
                    StringJoiner pj = new StringJoiner(",", "[", "]");
                    for (String[] p : m.params) pj.add("[" + q(p[0]) + "," + q(p[1]) + "]");
                    sb.append(",\"p\":").append(pj);
                }
                if (!m.typeParams.isEmpty()) sb.append(",\"tp\":").append(qList(m.typeParams));
                if (m.isStatic) sb.append(",\"s\":1");
                if (m.isEnumConstant) sb.append(",\"e\":1");
                if (m.isDeprecated) sb.append(",\"dep\":1");
                if (m.throwsChecked) sb.append(",\"x\":1");
                if (m.doc != null) sb.append(",\"doc\":").append(q(m.doc));
                j.add(sb.append('}'));
            }
            return j.toString();
        }
    }

    static String qList(List<String> l) {
        StringJoiner j = new StringJoiner(",", "[", "]");
        l.forEach(s -> j.add(q(s)));
        return j.toString();
    }

    static String q(String s) {
        StringBuilder sb = new StringBuilder("\"");
        for (char ch : s.toCharArray()) {
            switch (ch) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (ch < 0x20) sb.append(String.format("\\u%04x", (int) ch));
                    else sb.append(ch);
                }
            }
        }
        return sb.append('"').toString();
    }

    static void updateIndex(Path outDir, String label, String version, int javaVersion) throws IOException {
        Path index = outDir.resolve("index.json");
        // 1.21.4 < 1.21.10 < 26.1.2 のように、数字として並べる（古い順。最後が最新）
        Map<String, String> entries = new TreeMap<>(Extractor::compareVersions);
        if (Files.exists(index)) {
            Matcher m = Pattern.compile("\\{\"label\":\"([^\"]+)\"[^}]*}").matcher(Files.readString(index));
            while (m.find()) entries.put(m.group(1), m.group(0));
        }
        entries.put(label, "{\"label\":" + q(label) + ",\"paperVersion\":" + q(version) + ",\"javaVersion\":" + javaVersion + "}");
        Files.writeString(index, "[\n  " + String.join(",\n  ", entries.values()) + "\n]\n");
    }

    static int compareVersions(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? Integer.parseInt(x[i]) : 0, q = i < y.length ? Integer.parseInt(y[i]) : 0;
            if (p != q) return Integer.compare(p, q);
        }
        return 0;
    }
}
