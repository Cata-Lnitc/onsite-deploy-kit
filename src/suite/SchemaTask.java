// Offline build input. The deployment worker sets a single-purpose identity and drops it on exit.
import java.nio.file.Path;
import org.flywaydb.core.Flyway;

public final class SchemaTask {
    public static void main(String[] args) {
        try {
            if (args.length != 4 || !args[0].matches("validate|migrate")) throw new IllegalArgumentException();
            int expected = Integer.parseInt(args[1]);
            String url = System.getenv("ODK_MIGRATION_URL");
            if (url == null || !url.startsWith("jdbc:mysql://127.0.0.1:")) throw new IllegalArgumentException();
            String location = Path.of(args[2]).toRealPath().toString();
            Flyway flyway = Flyway.configure()
                .dataSource(url, System.getenv("ODK_MIGRATION_USER"), System.getenv("ODK_MIGRATION_PASSWORD"))
                .locations("filesystem:" + location)
                .defaultSchema(args[3]).createSchemas(false)
                .cleanDisabled(true).baselineOnMigrate(false).outOfOrder(false)
                .validateOnMigrate(true).validateMigrationNaming(true)
                .placeholderReplacement(false).load();
            if ("migrate".equals(args[0])) flyway.migrate();
            flyway.validate();
            var history = flyway.info().applied();
            if (history.length != expected) throw new IllegalStateException();
            for (int i = 0; i < history.length; ++i) {
                if (!String.valueOf(i + 1).equals(history[i].getVersion().getVersion())
                    || !history[i].getState().isApplied() || history[i].getState().isFailed()) {
                    throw new IllegalStateException();
                }
            }
            System.out.println("SCHEMA_VERIFIED " + expected);
        } catch (Exception | LinkageError ex) {
            // Never emit a caller's SQL, identifiers, values, paths or credentials.
            System.err.println("Flyway error " + ex.getClass().getSimpleName());
            System.exit(2);
        }
    }
}
