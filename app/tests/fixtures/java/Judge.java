import java.io.*;
import java.util.*;
import javax.xml.transform.stream.StreamSource;
import javax.xml.validation.*;
import org.xml.sax.*;

/** What the validator of Java says about XSD files, only for tests. Each line of the input: an XSD and its messages, with tabs between them. */
public class Judge {
  public static void main(String[] args) throws Exception {
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
    for (String line; (line = in.readLine()) != null; ) {
      String[] files = line.split("\t");
      final List<String> errors = new ArrayList<>();
      ErrorHandler all = new ErrorHandler() {
        public void warning(SAXParseException e) { }
        public void error(SAXParseException e) { errors.add(String.valueOf(e.getMessage())); }
        public void fatalError(SAXParseException e) { error(e); }
      };
      StringBuilder said = new StringBuilder();
      try {
        SchemaFactory factory = SchemaFactory.newInstance("http://www.w3.org/2001/XMLSchema");
        factory.setFeature("http://apache.org/xml/features/validation/schema-full-checking", true);
        // Nothing is read from the internet.
        factory.setProperty("http://javax.xml.XMLConstants/property/accessExternalSchema", "file");
        factory.setProperty("http://javax.xml.XMLConstants/property/accessExternalDTD", "");
        factory.setErrorHandler(all);
        Schema schema = null;
        try { schema = factory.newSchema(new File(files[0])); } catch (SAXException e) { if (errors.isEmpty()) errors.add(String.valueOf(e.getMessage())); }
        if (!errors.isEmpty()) said.append("refused\t").append(errors.get(0).replaceAll("\\s+", " "));
        else {
          said.append("ok");
          for (int i = 1; i < files.length; i++) {
            Validator v = schema.newValidator();
            v.setProperty("http://javax.xml.XMLConstants/property/accessExternalDTD", "");
            v.setProperty("http://javax.xml.XMLConstants/property/accessExternalSchema", "file");
            try { v.validate(new StreamSource(new File(files[i]))); said.append("\tyes"); }
            catch (SAXException e) { said.append("\tno"); }
            // Java 18 has no text for some of its own errors, and stops while it wants to say one. The message is still refused.
            catch (MissingResourceException e) { if (!String.valueOf(e.getMessage()).contains("key cvc-")) throw e; said.append("\tno"); }
          }
        }
      } catch (Exception e) { said.setLength(0); said.append("failed\t").append(e); }
      System.out.println(said);
    }
  }
}
